/**
 * Services shared by every request and the state of one request, created by
 * the site router (`app/server/site.server.ts`) for every document, data and
 * resource request and passed explicitly to the loaders and handlers.
 */

import type { ContentReader, ContentService } from './content.server.ts';
import { memoiseReader } from './content.server.ts';
import type { DirectusGateway } from './directus.server.ts';
import type { WebEnvironment } from './environment.server.ts';
import type { Logger } from './log.server.ts';
import { createNonce, isValidPreviewCookie, PREVIEW_COOKIE, readCookie } from './tokens.server.ts';

/** Services shared by every request. */
export interface ServerServices {
	readonly environment: WebEnvironment;
	readonly logger: Logger;
	readonly content: ContentService;
	readonly directus: DirectusGateway;
	readonly now: () => number;
}

/** State of one request. */
export interface RequestState {
	/** Nonce of the Content-Security-Policy of this response. */
	readonly nonce: string;
	/** The request carries a valid preview cookie: the cache is bypassed and the response is not indexed. */
	readonly preview: boolean;
	/** Content reader of this request: each resource is read at most once. */
	readonly content: ContentReader;
}

export interface RequestScope {
	readonly services: ServerServices;
	readonly state: RequestState;
}

/** Scope of a request whose `Cookie` header is `cookieHeader`. */
export function createRequestScope(
	services: ServerServices,
	cookieHeader: string | null,
): RequestScope {
	const cookie = readCookie(cookieHeader, PREVIEW_COOKIE);
	const preview =
		cookie !== null &&
		isValidPreviewCookie(cookie, services.environment.previewToken, services.now());
	return {
		services,
		state: {
			nonce: createNonce(),
			preview,
			content: memoiseReader(services.content.reader(preview)),
		},
	};
}
