/**
 * Response headers of everything React Router answers (documents, data
 * requests and resource routes), set by the root route's middleware.
 *
 * - `Content-Security-Policy`: the document policy with the request's nonce
 *   and the extra origins of `site_settings` for HTML documents; the
 *   restrictive non-document policy for everything else, unless the route
 *   set one.
 * - `Cache-Control`: `private, no-cache` unless the route set one (documents
 *   carry a per-request nonce and must never be stored by shared caches);
 *   `private, no-store` and `X-Robots-Tag: noindex, nofollow` in preview mode.
 * - `Retry-After` on 503 responses.
 *
 * The headers sent with every response (HSTS, `nosniff`, referrer and
 * permissions policies) are set by the Express application, see
 * `server/app.ts`.
 */

import type { MiddlewareFunction } from 'react-router';
import { RETRY_AFTER_SECONDS } from '../lib/errors.ts';
import { NOINDEX_CONTENT } from '../lib/seo.ts';
import { buildDocumentPolicy, NON_DOCUMENT_POLICY } from './csp.server.ts';
import { requestScope } from './pages.server.ts';

/** Extra origins of the policy: none while `site_settings` cannot be read. */
async function extraOrigins(
	read: () => Promise<{ readonly site: { readonly cspExtraOrigins: readonly string[] } }>,
) {
	try {
		return (await read()).site.cspExtraOrigins;
	} catch {
		return [];
	}
}

export const responseHeadersMiddleware: MiddlewareFunction<Response> = async (
	{ context },
	next,
) => {
	const { services, state } = requestScope(context);
	const response = await next();
	const { headers } = response;
	const isDocument = headers.get('Content-Type')?.startsWith('text/html') === true;

	if (isDocument) {
		headers.set(
			'Content-Security-Policy',
			buildDocumentPolicy({
				nonce: state.nonce,
				frameAncestor: services.environment.directusPublicUrl,
				extraOrigins: await extraOrigins(() => state.content.layout()),
				upgradeInsecureRequests: services.environment.siteUrl.startsWith('https:'),
				development: services.environment.nodeEnv === 'development',
			}),
		);
	} else if (!headers.has('Content-Security-Policy')) {
		headers.set('Content-Security-Policy', NON_DOCUMENT_POLICY);
	}

	if (state.preview) {
		headers.set('Cache-Control', 'private, no-store');
		headers.set('X-Robots-Tag', NOINDEX_CONTENT);
	} else if (!headers.has('Cache-Control')) {
		headers.set('Cache-Control', 'private, no-cache');
	}

	if (response.status === 503 && !headers.has('Retry-After')) {
		headers.set('Retry-After', String(RETRY_AFTER_SECONDS));
	}
	return response;
};
