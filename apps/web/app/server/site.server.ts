/**
 * Everything the website answers besides its static files and health
 * endpoints, as an Express router:
 *
 * - the resource endpoints of `app/server/resources.server.ts`, through the
 *   Web `Request`/`Response` adapter. Their paths are matched as the pages'
 *   are, with React Router's `matchRoutes` on the path of the request URL:
 *   case-insensitive, a trailing slash allowed, parameters decoded, and a
 *   path that cannot be decoded matched as it is;
 * - `GET /_data/<path>?<search>`: the route data of a location as JSON
 *   (`{ layout, page }`), with the status the document of that location
 *   would have, for client-side navigation;
 * - every other `GET` or `HEAD` request: the HTML document of the location
 *   (`app/entry.server.tsx`), its data loaded before rendering starts.
 *
 * Every response gets the headers of `app/server/response-headers.server.ts`.
 * Errors that are not part of a result (anything but a missing page or
 * unavailable content) are logged as `Request failed`, except for requests
 * the client abandoned.
 */

import type { ServerResponse } from 'node:http';
import express, { type Request as ExpressRequest, type RequestHandler } from 'express';
import { matchRoutes } from 'react-router';
import { type DocumentRender, renderDocument } from '../entry.server.tsx';
import {
	DATA_PATH_PREFIX,
	type DocumentPayload,
	type RouteData,
	statusOf,
} from '../lib/route-data.ts';
import type { DocumentScripts } from './client-manifest.server.ts';
import { showsGate } from './gate.server.ts';
import { methodNotAllowedResponse, textResponse } from './http.server.ts';
import { errorFields, loggablePath } from './log.server.ts';
import { PREVIEW_ROUTE_PATH } from './preview-route.server.ts';
import {
	media,
	preview,
	type ResourceHandler,
	type ResourceParams,
	revalidate,
	robots,
	sitemap,
} from './resources.server.ts';
import { applyResponseHeaders, policyOrigins } from './response-headers.server.ts';
import { loadRoute } from './route.server.ts';
import { createRequestScope, type RequestScope, type ServerServices } from './scope.server.ts';
import {
	closeSignal,
	copyResponseHead,
	requestUrl,
	sendResponseBody,
	toWebRequest,
} from './web-adapter.server.ts';

export interface SiteOptions {
	readonly services: ServerServices;
	/** Bootstrap module and module preloads of every document. */
	readonly scripts: DocumentScripts;
}

export type SiteRouterFactory = (options: SiteOptions) => express.Router;

const DOCUMENT_METHODS = 'GET, HEAD';

const NOINDEX = 'noindex';

interface RequestContext {
	readonly scope: RequestScope;
	readonly url: URL;
	readonly signal: AbortSignal;
	readonly reportFailure: (error: unknown) => void;
}

/** URL of the request on the site's origin; `null` when its target is not a valid path. */
function siteUrl(services: ServerServices, request: ExpressRequest): URL | null {
	return requestUrl(new URL(services.environment.siteUrl).origin, request.originalUrl);
}

function requestContext(
	services: ServerServices,
	request: ExpressRequest,
	response: ServerResponse,
	url: URL,
): RequestContext {
	const signal = closeSignal(response);
	return {
		scope: createRequestScope(services, request.get('Cookie') ?? null),
		url,
		signal,
		reportFailure(error) {
			if (!signal.aborted) {
				services.logger.error('Request failed', {
					method: request.method,
					path: loggablePath(url.pathname),
					error: errorFields(error),
				});
			}
		},
	};
}

/** Sends `webResponse` with the site's response headers. */
async function sendWithHeaders(
	response: ServerResponse,
	webResponse: Response,
	scope: RequestScope,
	method: string,
): Promise<void> {
	copyResponseHead(response, webResponse);
	applyResponseHeaders(response, scope, []);
	await sendResponseBody(response, webResponse, method);
}

function badRequest(): Response {
	return textResponse(400, 'Bad Request\n');
}

interface ResourceRoute {
	readonly path: string;
	/** `read`: `GET` and `HEAD` only, other methods get the answer of the documents. */
	readonly methods: 'any' | 'read';
	readonly handler: ResourceHandler;
}

const RESOURCE_ROUTES: ResourceRoute[] = [
	{ path: '/api/revalidate', methods: 'any', handler: revalidate },
	{ path: PREVIEW_ROUTE_PATH, methods: 'read', handler: preview },
	{ path: '/media/:id/:version', methods: 'read', handler: media },
	{ path: '/sitemap.xml', methods: 'read', handler: sitemap },
	{ path: '/robots.txt', methods: 'read', handler: robots },
];

export interface ResourceMatch {
	readonly handler: ResourceHandler;
	readonly params: ResourceParams;
}

/** The resource endpoint of `pathname` for `method`; `null` when the request is not for one. */
export function matchResource(pathname: string, method: string): ResourceMatch | null {
	const match = matchRoutes(RESOURCE_ROUTES, pathname)?.[0];
	if (match === undefined) {
		return null;
	}
	const { route, params } = match;
	if (route.methods === 'read' && method !== 'GET' && method !== 'HEAD') {
		return null;
	}
	return { handler: route.handler, params };
}

/** Answers the requests for a resource endpoint; passes every other request on. */
function resourceRoutes(services: ServerServices): RequestHandler {
	return async (request, response, next) => {
		const url = siteUrl(services, request);
		const match = url === null ? null : matchResource(url.pathname, request.method);
		if (url === null || match === null) {
			next();
			return;
		}
		const context = requestContext(services, request, response, url);
		const { scope, signal } = context;
		let webResponse: Response;
		try {
			webResponse = await match.handler(toWebRequest(request, url, signal), scope, match.params);
		} catch (error) {
			context.reportFailure(error);
			webResponse = textResponse(500, 'Internal Server Error\n');
		}
		try {
			await sendWithHeaders(response, webResponse, scope, request.method);
		} catch (error) {
			services.logger.error('Request failed', {
				method: request.method,
				path: loggablePath(url.pathname),
				error: errorFields(error),
			});
		}
	};
}

/**
 * The context of a `GET` or `HEAD` request for a location; `null` once any
 * other request is answered: 400 for a target that is not a valid path, 405
 * for another method.
 */
async function readableContext(
	services: ServerServices,
	request: ExpressRequest,
	response: ServerResponse,
): Promise<RequestContext | null> {
	const url = siteUrl(services, request);
	const method = request.method;
	if (url !== null && (method === 'GET' || method === 'HEAD')) {
		return requestContext(services, request, response, url);
	}
	const scope = createRequestScope(services, url === null ? null : (request.get('Cookie') ?? null));
	await sendWithHeaders(
		response,
		url === null ? badRequest() : methodNotAllowedResponse(DOCUMENT_METHODS),
		scope,
		method,
	);
	return null;
}

/** The location of a data request: the path after the prefix, and the search. */
function dataLocation(url: URL): { readonly pathname: string; readonly search: string } {
	const pathname = url.pathname.slice(DATA_PATH_PREFIX.length);
	return { pathname: pathname === '' ? '/' : pathname, search: url.search };
}

function dataHandler(services: ServerServices): RequestHandler {
	return async (request, response) => {
		const context = await readableContext(services, request, response);
		if (context === null) {
			return;
		}
		const { scope, url } = context;
		const method = request.method;
		const data: RouteData = await loadRoute(
			scope,
			dataLocation(url).pathname,
			context.reportFailure,
		);
		response.statusCode = statusOf(data.page);
		response.setHeader('Content-Type', 'application/json; charset=utf-8');
		response.setHeader('X-Robots-Tag', NOINDEX);
		applyResponseHeaders(response, scope, []);
		response.end(method === 'HEAD' ? undefined : JSON.stringify(data));
	};
}

function documentHandler(options: SiteOptions): RequestHandler {
	const { services, scripts } = options;
	return async (request, response) => {
		const context = await readableContext(services, request, response);
		if (context === null) {
			return;
		}
		const { scope, url, signal } = context;
		const method = request.method;
		const data = await loadRoute(scope, url.pathname, context.reportFailure);
		const showGate = showsGate(
			{ headers: { get: (name) => request.get(name) ?? null } },
			scope.state.preview,
		);
		const payload: DocumentPayload = {
			document: {
				showGate,
				preview: scope.state.preview,
				visualEditorOrigin: scope.state.preview ? services.environment.directusPublicUrl : null,
				introModules: showGate ? scripts.introModules : [],
			},
			data,
		};
		const origins = await policyOrigins(scope);
		const render: DocumentRender = {
			nonce: scope.state.nonce,
			payload,
			scripts,
			setHeaders: (target) => {
				applyResponseHeaders(target, scope, origins);
			},
			reportError: (error, streaming) => {
				if (streaming) {
					services.logger.error('Streaming render failed', {
						path: loggablePath(url.pathname),
						error: errorFields(error),
					});
				} else {
					context.reportFailure(error);
				}
			},
		};
		await renderDocument(
			response,
			{
				method,
				location: { pathname: url.pathname, search: url.search },
				userAgent: request.get('User-Agent') ?? null,
				signal,
			},
			render,
		);
	};
}

export const createSiteRouter: SiteRouterFactory = (options) => {
	const { services } = options;
	const router = express.Router();
	router.use(resourceRoutes(services));
	router.use(DATA_PATH_PREFIX, dataHandler(services));
	router.use(documentHandler(options));
	return router;
};
