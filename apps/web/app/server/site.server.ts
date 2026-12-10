/**
 * Everything the website answers besides its static files and health
 * endpoints, as an Express router. Each request is dispatched once, on the
 * path of its URL on the site's origin (dot segments resolved), in this
 * order:
 *
 * - a target that is not a valid path: `400`;
 * - the resource endpoints of `app/server/resources.server.ts`, through the
 *   Web `Request`/`Response` adapter. Their paths are matched as the pages'
 *   are (`matchFirstRoute`, `app/lib/route-match.ts`): case-insensitive, a
 *   trailing slash allowed, parameters decoded. A path that does not
 *   percent-decode but has the shape of an endpoint with parameters gets
 *   that endpoint's plain `404`, as for an unknown file or a wrong token;
 * - any other method than `GET` or `HEAD`: `405`;
 * - `GET /_data/<path>?<search>` (the prefix in any letter case): the route
 *   data of a location as JSON (`{ layout, page }`), with the status the
 *   document of that location would have, for client-side navigation;
 * - every other request: the HTML document of the location
 *   (`app/entry.server.tsx`), its data loaded before rendering starts.
 *
 * Any other location whose path does not percent-decode matches no page,
 * so it gets the 404 "command not found" result like any other unknown
 * path.
 *
 * Every response gets the headers of `app/server/response-headers.server.ts`.
 * Errors that are not part of a result (anything but a missing page or
 * unavailable content) are logged as `Request failed`, except for requests
 * the client abandoned.
 */

import type { ServerResponse } from 'node:http';
import express, { type Request as ExpressRequest } from 'express';
import { type DocumentRender, renderDocument } from '../entry.server.tsx';
import {
	DATA_PATH_PREFIX,
	type DocumentPayload,
	type RouteData,
	statusOf,
} from '../lib/route-data.ts';
import {
	decodesPath,
	matchFirstRoute,
	matchRouteShape,
	type PathMatch,
} from '../lib/route-match.ts';
import type { DocumentScripts } from './client-manifest.server.ts';
import { environmentSecrets } from './environment.server.ts';
import { showsGate } from './gate.server.ts';
import { methodNotAllowedResponse, notFoundResponse, textResponse } from './http.server.ts';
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
					path: loggablePath(url.pathname, environmentSecrets(services.environment)),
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

/** The answer of the endpoints to a parameter that names nothing: an unknown file, a wrong token. */
const notFound: ResourceHandler = () => notFoundResponse();

/**
 * The route of the resource endpoint `pathname` is for, with its parameters.
 * A path that does not percent-decode matches no endpoint; when its shape is
 * that of an endpoint with parameters (`/media/%/1`, `/api/preview/<token>/%`),
 * it gets the endpoint's answer to a parameter that names nothing, `notFound`,
 * and never a document.
 */
function resourceRoute(pathname: string): PathMatch<ResourceRoute> | null {
	if (decodesPath(pathname)) {
		return matchFirstRoute(RESOURCE_ROUTES, pathname);
	}
	const route = matchRouteShape(RESOURCE_ROUTES, pathname);
	return route === null ? null : { route: { ...route, handler: notFound }, params: {} };
}

/** The resource endpoint of `pathname` for `method`; `null` when the request is not for one. */
export function matchResource(pathname: string, method: string): ResourceMatch | null {
	const match = resourceRoute(pathname);
	if (match === null) {
		return null;
	}
	const { route, params } = match;
	if (route.methods === 'read' && method !== 'GET' && method !== 'HEAD') {
		return null;
	}
	return { handler: route.handler, params };
}

async function answerResource(
	services: ServerServices,
	request: ExpressRequest,
	response: ServerResponse,
	url: URL,
	match: ResourceMatch,
): Promise<void> {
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
			path: loggablePath(url.pathname, environmentSecrets(services.environment)),
			error: errorFields(error),
		});
	}
}

/**
 * Answers a request that is not for a location: 400 for a target that is
 * not a valid path, read without the preview cookie, and 405 for a method
 * other than `GET` or `HEAD`.
 */
async function refuse(
	services: ServerServices,
	request: ExpressRequest,
	response: ServerResponse,
	url: URL | null,
): Promise<void> {
	const scope = createRequestScope(services, url === null ? null : (request.get('Cookie') ?? null));
	await sendWithHeaders(
		response,
		url === null ? badRequest() : methodNotAllowedResponse(DOCUMENT_METHODS),
		scope,
		request.method,
	);
}

/**
 * The location of a data request, the path after the `/_data` prefix (`/`
 * when nothing follows it); `null` when `pathname` is not under the prefix.
 */
export function dataLocationPath(pathname: string): string | null {
	const prefix = pathname.slice(0, DATA_PATH_PREFIX.length);
	const rest = pathname.slice(DATA_PATH_PREFIX.length);
	if (prefix.toLowerCase() !== DATA_PATH_PREFIX || !(rest === '' || rest.startsWith('/'))) {
		return null;
	}
	return rest === '' ? '/' : rest;
}

async function answerData(
	request: ExpressRequest,
	response: ServerResponse,
	context: RequestContext,
	pathname: string,
): Promise<void> {
	const { scope } = context;
	const data: RouteData = await loadRoute(scope, pathname, context.reportFailure);
	response.statusCode = statusOf(data.page);
	response.setHeader('Content-Type', 'application/json; charset=utf-8');
	response.setHeader('X-Robots-Tag', NOINDEX);
	applyResponseHeaders(response, scope, []);
	response.end(request.method === 'HEAD' ? undefined : JSON.stringify(data));
}

async function answerDocument(
	options: SiteOptions,
	request: ExpressRequest,
	response: ServerResponse,
	context: RequestContext,
): Promise<void> {
	const { services, scripts } = options;
	const { scope, url, signal } = context;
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
					path: loggablePath(url.pathname, environmentSecrets(services.environment)),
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
			method: request.method,
			location: { pathname: url.pathname, search: url.search },
			userAgent: request.get('User-Agent') ?? null,
			signal,
		},
		render,
	);
}

export const createSiteRouter: SiteRouterFactory = (options) => {
	const { services } = options;
	const router = express.Router();
	router.use(async (request, response) => {
		const url = siteUrl(services, request);
		if (url === null) {
			await refuse(services, request, response, null);
			return;
		}
		const resource = matchResource(url.pathname, request.method);
		if (resource !== null) {
			await answerResource(services, request, response, url, resource);
			return;
		}
		if (request.method !== 'GET' && request.method !== 'HEAD') {
			await refuse(services, request, response, url);
			return;
		}
		const context = requestContext(services, request, response, url);
		const dataPath = dataLocationPath(url.pathname);
		if (dataPath === null) {
			await answerDocument(options, request, response, context);
		} else {
			await answerData(request, response, context, dataPath);
		}
	});
	return router;
};
