/**
 * Values the server passes to route loaders, actions and middleware through
 * React Router's context. `server/app.ts` sets both for every request.
 */

import { createContext } from 'react-router';
import type { ContentReader, ContentService } from './server/content.server.ts';
import type { DirectusGateway } from './server/directus.server.ts';
import type { WebEnvironment } from './server/environment.server.ts';
import type { Logger } from './server/log.server.ts';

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

export const servicesContext = createContext<ServerServices>();

export const requestStateContext = createContext<RequestState>();
