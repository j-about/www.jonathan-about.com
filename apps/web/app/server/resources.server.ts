/**
 * HTTP endpoints of the website besides its pages, as handlers from a Web
 * `Request` to a Web `Response`; the site router mounts them on their paths
 * (`app/server/site.server.ts`).
 *
 * - `POST /api/revalidate`: cache invalidation webhook, called by the
 *   Directus cache invalidation flow on every content change. The
 *   request must carry `Authorization: Bearer <REVALIDATE_TOKEN>`; the token
 *   is compared in constant time. The optional JSON body (`{"event":
 *   "items.update", "collection": "projects"}`) is only logged. Every cached
 *   resource is marked invalid: the next request for it waits for a fresh
 *   load from Directus.
 * - `GET /api/preview/<token>/<path>`: entry point of Directus Live Preview.
 *   With the right `PREVIEW_TOKEN` (compared in constant time), the response
 *   sets the preview cookie, redirects to `/<path>` and logs `/<path>` as
 *   `loggablePath` writes it; with any other token it is a plain 404. In
 *   preview mode pages are read straight from Directus, bypassing the cache,
 *   and are not indexed.
 * - `GET /media/<file id>/<version>`: share images, proxied from Directus
 *   through the `share` preset (see `app/server/media.server.ts`): the image
 *   of a referenced file at its current version (`Cache-Control: public,
 *   max-age=31536000, immutable`), `307` to the current URL for an outdated
 *   version, `404` for an unknown or unreferenced file, `503` with
 *   `Retry-After` while Directus is unreachable.
 * - `GET /sitemap.xml`: the canonical URL of every page and every project.
 * - `GET /robots.txt`: crawling rules and the sitemap's address.
 */

import { RETRY_AFTER_SECONDS } from '../lib/errors.ts';
import { NOINDEX_CONTENT } from '../lib/seo.ts';
import { environmentSecrets } from './environment.server.ts';
import { ContentUnavailableError } from './errors.server.ts';
import { methodNotAllowedResponse, notFoundResponse, textResponse } from './http.server.ts';
import { loggablePath } from './log.server.ts';
import { fetchMedia, referencedFiles, resolveMedia } from './media.server.ts';
import type { RequestScope } from './scope.server.ts';
import { buildRobots, buildSitemap, sitemapPaths } from './seo.server.ts';
import {
	bearerToken,
	createPreviewCookieValue,
	previewRedirectPath,
	previewSetCookie,
	secretsMatch,
} from './tokens.server.ts';

/** Decoded path parameters of the matched endpoint; `*` is the rest of a path ending in `/*`. */
export type ResourceParams = Readonly<Record<string, string | undefined>>;

export type ResourceHandler = (
	request: Request,
	scope: RequestScope,
	params: ResourceParams,
) => Promise<Response> | Response;

/** Largest request body of the revalidation webhook, in bytes. */
const MAX_BODY_BYTES = 4096;

/** Event and collection names, as Directus writes them. */
const NAME = /^[a-z0-9_.-]{1,64}$/;

interface RevalidationNotice {
	readonly event: string | null;
	readonly collection: string | null;
}

/** Parses the optional JSON body of the webhook; `null` when it is not a JSON object. */
export function parseRevalidationNotice(body: string): RevalidationNotice | null {
	if (body.trim() === '') {
		return { event: null, collection: null };
	}
	let value: unknown;
	try {
		value = JSON.parse(body);
	} catch {
		return null;
	}
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		return null;
	}
	const name = (key: string): string | null => {
		const field: unknown = Object.hasOwn(value, key) ? Reflect.get(value, key) : undefined;
		return typeof field === 'string' && NAME.test(field) ? field : null;
	};
	return { event: name('event'), collection: name('collection') };
}

export const revalidate: ResourceHandler = async (request, scope) => {
	const { services } = scope;
	const logger = services.logger.child({ module: 'revalidate' });
	if (request.method !== 'POST') {
		return methodNotAllowedResponse('POST');
	}
	const token = bearerToken(request.headers.get('Authorization'));
	if (token === null || !secretsMatch(token, services.environment.revalidateToken)) {
		logger.warn('Revalidation refused', {
			reason: token === null ? 'missing token' : 'invalid token',
		});
		return textResponse(401, 'Unauthorized\n', { 'WWW-Authenticate': 'Bearer' });
	}
	const length = Number(request.headers.get('Content-Length') ?? '0');
	if (!Number.isFinite(length) || length > MAX_BODY_BYTES) {
		return textResponse(413, 'Payload Too Large\n');
	}
	const body = await request.text();
	if (Buffer.byteLength(body, 'utf8') > MAX_BODY_BYTES) {
		return textResponse(413, 'Payload Too Large\n');
	}
	const notice = parseRevalidationNotice(body);
	if (notice === null) {
		return textResponse(400, 'Bad Request\n');
	}
	services.content.invalidate();
	logger.info('Content cache invalidated', { event: notice.event, collection: notice.collection });
	return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
};

export const preview: ResourceHandler = (request, scope, params) => {
	const { services } = scope;
	const { environment } = services;
	if (!secretsMatch(params.token ?? '', environment.previewToken)) {
		return notFoundResponse();
	}
	const location = previewRedirectPath(params['*'] ?? '', new URL(request.url).search);
	const cookie = createPreviewCookieValue(environment.previewToken, services.now());
	services.logger.child({ module: 'preview' }).info('Preview mode started', {
		path: loggablePath(
			new URL(location, environment.siteUrl).pathname,
			environmentSecrets(environment),
		),
	});
	return new Response(null, {
		status: 302,
		headers: {
			Location: location,
			'Set-Cookie': previewSetCookie(cookie, environment.siteUrl.startsWith('https:')),
			'Cache-Control': 'no-store',
			'X-Robots-Tag': NOINDEX_CONTENT,
		},
	});
};

/** Time allowed for Directus to answer with the image, in milliseconds. */
const MEDIA_TIMEOUT_MS = 10_000;

function unavailableResponse(): Response {
	return textResponse(503, 'Service Unavailable\n', { 'Retry-After': String(RETRY_AFTER_SECONDS) });
}

export const media: ResourceHandler = async (_request, scope, params) => {
	const { services, state } = scope;
	let layout: Awaited<ReturnType<typeof state.content.layout>>;
	try {
		layout = await state.content.layout();
	} catch (error) {
		if (error instanceof ContentUnavailableError) {
			return unavailableResponse();
		}
		throw error;
	}
	const resolution = resolveMedia(params.id ?? '', params.version ?? '', referencedFiles(layout));
	switch (resolution.kind) {
		case 'not-found':
			return notFoundResponse();
		case 'redirect':
			return new Response(null, {
				status: 307,
				headers: { Location: resolution.location, 'Cache-Control': 'no-cache' },
			});
		case 'serve': {
			const result = await fetchMedia(services.directus, resolution.file, MEDIA_TIMEOUT_MS);
			switch (result.kind) {
				case 'ok':
					return result.response;
				case 'not-found':
					return notFoundResponse();
				case 'unavailable':
					services.logger.warn('Media unavailable', { module: 'media', file: resolution.file.id });
					return unavailableResponse();
			}
		}
	}
};

export const sitemap: ResourceHandler = async (_request, scope) => {
	const { services, state } = scope;
	let layout: Awaited<ReturnType<typeof state.content.layout>>;
	let projects: Awaited<ReturnType<typeof state.content.projects>>;
	try {
		[layout, projects] = await Promise.all([state.content.layout(), state.content.projects()]);
	} catch (error) {
		if (error instanceof ContentUnavailableError) {
			return unavailableResponse();
		}
		throw error;
	}
	return new Response(buildSitemap(services.environment.siteUrl, sitemapPaths(layout, projects)), {
		headers: {
			'Content-Type': 'application/xml; charset=utf-8',
			'Cache-Control': 'public, max-age=300',
		},
	});
};

export const robots: ResourceHandler = (_request, scope) =>
	new Response(buildRobots(scope.services.environment.siteUrl), {
		headers: {
			'Content-Type': 'text/plain; charset=utf-8',
			'Cache-Control': 'public, max-age=3600',
		},
	});
