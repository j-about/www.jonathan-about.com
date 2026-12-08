/**
 * Everything the website answers besides its static files and health
 * endpoints, as an Express router:
 *
 * - the resource endpoints of `app/server/resources.server.ts`, through the
 *   Web `Request`/`Response` adapter;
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
import {
	media,
	preview,
	type ResourceHandler,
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

function requestContext(
	services: ServerServices,
	request: ExpressRequest,
	response: ServerResponse,
): RequestContext | null {
	const url = requestUrl(new URL(services.environment.siteUrl).origin, request.originalUrl);
	if (url === null) {
		return null;
	}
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

/** Express route of a resource handler. */
function resourceRoute(services: ServerServices, handler: ResourceHandler): RequestHandler {
	return async (request, response) => {
		const context = requestContext(services, request, response);
		if (context === null) {
			await sendWithHeaders(
				response,
				badRequest(),
				createRequestScope(services, null),
				request.method,
			);
			return;
		}
		const { scope, url, signal } = context;
		let webResponse: Response;
		try {
			const params: Record<string, string> = {};
			for (const [name, value] of Object.entries(request.params)) {
				params[name] = Array.isArray(value) ? value.join('/') : String(value);
			}
			webResponse = await handler(toWebRequest(request, url, signal), scope, params);
		} catch (error) {
			context.reportFailure(error);
			webResponse = textResponse(500, 'Internal Server Error\n');
		}
		await sendWithHeaders(response, webResponse, scope, request.method);
	};
}

/** The location of a data request: the path after the prefix, and the search. */
function dataLocation(url: URL): { readonly pathname: string; readonly search: string } {
	const pathname = url.pathname.slice(DATA_PATH_PREFIX.length);
	return { pathname: pathname === '' ? '/' : pathname, search: url.search };
}

function dataHandler(services: ServerServices): RequestHandler {
	return async (request, response) => {
		const context = requestContext(services, request, response);
		const method = request.method;
		if (context === null || (method !== 'GET' && method !== 'HEAD')) {
			const scope = context?.scope ?? createRequestScope(services, null);
			await sendWithHeaders(
				response,
				context === null ? badRequest() : methodNotAllowedResponse(DOCUMENT_METHODS),
				scope,
				method,
			);
			return;
		}
		const { scope, url } = context;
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
		const context = requestContext(services, request, response);
		const method = request.method;
		if (context === null || (method !== 'GET' && method !== 'HEAD')) {
			const scope = context?.scope ?? createRequestScope(services, null);
			await sendWithHeaders(
				response,
				context === null ? badRequest() : methodNotAllowedResponse(DOCUMENT_METHODS),
				scope,
				method,
			);
			return;
		}
		const { scope, url, signal } = context;
		const data = await loadRoute(scope, url.pathname, context.reportFailure);
		const payload: DocumentPayload = {
			document: {
				showGate: showsGate(
					{ headers: { get: (name) => request.get(name) ?? null } },
					scope.state.preview,
				),
				preview: scope.state.preview,
				visualEditorOrigin: scope.state.preview ? services.environment.directusPublicUrl : null,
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
				location: `${url.pathname}${url.search}`,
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
	router.all('/api/revalidate', resourceRoute(services, revalidate));
	router.get('/api/preview/:token{/*path}', resourceRoute(services, preview));
	router.get('/media/:id/:version', resourceRoute(services, media));
	router.get('/sitemap.xml', resourceRoute(services, sitemap));
	router.get('/robots.txt', resourceRoute(services, robots));
	router.use(DATA_PATH_PREFIX, dataHandler(services));
	router.use(documentHandler(options));
	return router;
};
