/**
 * Response headers of everything the site router answers (documents, data
 * responses and resource routes), applied once the status and the
 * `Content-Type` of the response are set and before its body is written.
 * Documents also need the extra origins of their policy, read beforehand
 * with `policyOrigins`.
 *
 * - `Content-Security-Policy`: the document policy with the request's nonce
 *   and the extra origins of `site_settings` for HTML documents, with the
 *   images of the Visual Editor in preview mode; the
 *   restrictive non-document policy for everything else, unless the handler
 *   set one.
 * - `Cache-Control`: `private, no-cache` unless the handler set one
 *   (documents carry a per-request nonce and must never be stored by shared
 *   caches); `private, no-store` and `X-Robots-Tag: noindex, nofollow` in
 *   preview mode.
 * - `Retry-After` on 503 responses.
 *
 * The headers sent with every response (HSTS, `nosniff`, referrer and
 * permissions policies) are set by the Express application, see
 * `server/app.ts`.
 */

import { RETRY_AFTER_SECONDS } from '../lib/errors.ts';
import { NOINDEX_CONTENT } from '../lib/seo.ts';
import { buildDocumentPolicy, NON_DOCUMENT_POLICY } from './csp.server.ts';
import type { RequestScope } from './scope.server.ts';

/** The part of a Node.js response whose headers are set. */
export interface HeaderTarget {
	readonly statusCode: number;
	getHeader(name: string): number | string | string[] | undefined;
	hasHeader(name: string): boolean;
	setHeader(name: string, value: string): unknown;
}

/** Extra origins of the document policy: none while `site_settings` cannot be read. */
export async function policyOrigins(scope: RequestScope): Promise<readonly string[]> {
	try {
		return (await scope.state.content.layout()).site.cspExtraOrigins;
	} catch {
		return [];
	}
}

export function applyResponseHeaders(
	response: HeaderTarget,
	scope: RequestScope,
	extraOrigins: readonly string[],
): void {
	const { services, state } = scope;
	const contentType = response.getHeader('Content-Type');
	const isDocument = typeof contentType === 'string' && contentType.startsWith('text/html');

	if (isDocument) {
		response.setHeader(
			'Content-Security-Policy',
			buildDocumentPolicy({
				nonce: state.nonce,
				frameAncestor: services.environment.directusPublicUrl,
				extraOrigins,
				upgradeInsecureRequests: services.environment.siteUrl.startsWith('https:'),
				development: services.environment.nodeEnv === 'development',
				visualEditing: state.preview,
			}),
		);
	} else if (!response.hasHeader('Content-Security-Policy')) {
		response.setHeader('Content-Security-Policy', NON_DOCUMENT_POLICY);
	}

	if (state.preview) {
		response.setHeader('Cache-Control', 'private, no-store');
		response.setHeader('X-Robots-Tag', NOINDEX_CONTENT);
	} else if (!response.hasHeader('Cache-Control')) {
		response.setHeader('Cache-Control', 'private, no-cache');
	}

	if (response.statusCode === 503 && !response.hasHeader('Retry-After')) {
		response.setHeader('Retry-After', String(RETRY_AFTER_SECONDS));
	}
}
