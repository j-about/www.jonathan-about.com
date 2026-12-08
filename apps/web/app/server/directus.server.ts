/**
 * Access to Directus over the internal network.
 *
 * Content is read with `@directus/sdk`, typed with the generated
 * `ContentSchema` (plus `directus_files`, so that file relations can be
 * expanded), and authenticated with the static token of the read-only
 * `site-reader` user. Every request has a timeout, and every failure (network
 * error, timeout, error status) becomes a `DirectusRequestError` that carries
 * the HTTP status but neither the token nor the response body.
 */

import {
	createDirectus,
	type DirectusClient,
	type DirectusFile,
	isDirectusError,
	type RestClient,
	type RestCommand,
	rest,
	type StaticTokenClient,
	staticToken,
} from '@directus/sdk';
import type { ContentSchema } from '@jonathan-about/shared/content';
import { DirectusRequestError } from './errors.server.ts';

/** Schema the website reads: the content collections and the files they reference. */
export interface WebSchema extends ContentSchema {
	directus_files: DirectusFile<ContentSchema>[];
}

export type FetchFunction = (input: string, init?: RequestInit) => Promise<Response>;

export interface DirectusGatewayOptions {
	/** Base URL of Directus on the internal network, without a trailing slash. */
	readonly baseUrl: string;
	readonly token: string;
	/** Timeout of each content request. */
	readonly timeoutMs: number;
	readonly fetch?: FetchFunction;
}

export interface DirectusGateway {
	/** Runs an SDK command; rejects with `DirectusRequestError`. */
	request<Output>(command: RestCommand<Output, WebSchema>): Promise<Output>;
	/** `GET /server/ping`: true when Directus answers within `timeoutMs`. */
	ping(timeoutMs: number): Promise<boolean>;
	/**
	 * `GET /assets/<id>?key=<preset>` with the read token. Resolves with the
	 * Directus response whatever its status; rejects with `DirectusRequestError`
	 * when no response arrives.
	 */
	fetchAsset(id: string, preset: string, timeoutMs: number): Promise<Response>;
}

type ContentClient = DirectusClient<WebSchema> &
	StaticTokenClient<WebSchema> &
	RestClient<WebSchema>;

function statusOf(error: unknown): number | null {
	if (isDirectusError(error) && error.response instanceof Response) {
		return error.response.status;
	}
	return null;
}

function describe(error: unknown): string {
	if (
		error instanceof DOMException &&
		(error.name === 'TimeoutError' || error.name === 'AbortError')
	) {
		return 'Directus request timed out';
	}
	const status = statusOf(error);
	if (status !== null) {
		return `Directus answered ${status}`;
	}
	return 'Directus request failed';
}

export function createDirectusGateway(options: DirectusGatewayOptions): DirectusGateway {
	const fetchImplementation: FetchFunction = options.fetch ?? ((input, init) => fetch(input, init));

	const timedFetch: FetchFunction = (input, init) =>
		fetchImplementation(input, { ...init, signal: AbortSignal.timeout(options.timeoutMs) });

	const client: ContentClient = createDirectus<WebSchema>(options.baseUrl, {
		globals: { fetch: timedFetch },
	})
		.with(staticToken(options.token))
		.with(rest());

	return {
		async request<Output>(command: RestCommand<Output, WebSchema>): Promise<Output> {
			try {
				return await client.request(command);
			} catch (error) {
				throw new DirectusRequestError(describe(error), statusOf(error), { cause: error });
			}
		},

		async ping(timeoutMs: number): Promise<boolean> {
			try {
				const response = await fetchImplementation(`${options.baseUrl}/server/ping`, {
					signal: AbortSignal.timeout(timeoutMs),
				});
				await response.body?.cancel();
				return response.ok;
			} catch {
				return false;
			}
		},

		async fetchAsset(id: string, preset: string, timeoutMs: number): Promise<Response> {
			const url = `${options.baseUrl}/assets/${encodeURIComponent(id)}?key=${encodeURIComponent(preset)}`;
			try {
				return await fetchImplementation(url, {
					headers: { Authorization: `Bearer ${options.token}` },
					signal: AbortSignal.timeout(timeoutMs),
				});
			} catch (error) {
				throw new DirectusRequestError(describe(error), null, { cause: error });
			}
		},
	};
}
