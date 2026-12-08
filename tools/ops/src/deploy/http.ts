/** JSON over HTTP for the Dokploy and GitHub clients. */

export type Fetch = (input: URL, init: RequestInit) => Promise<Response>;

const REQUEST_TIMEOUT_MS = 30_000;

/**
 * A request that did not succeed. The message names the operation and the
 * HTTP status; it never contains a header value, so no credential reaches the
 * CI log.
 */
export class HttpError extends Error {
	override readonly name = 'HttpError';
	readonly status: number | null;

	constructor(message: string, status: number | null, options?: ErrorOptions) {
		super(message, options);
		this.status = status;
	}

	/** Network failures, timeouts, rate limits and server errors may succeed when retried. */
	get transient(): boolean {
		return this.status === null || this.status === 429 || this.status >= 500;
	}
}

export async function requestJson(
	fetch: Fetch,
	operation: string,
	url: URL,
	init: RequestInit,
): Promise<unknown> {
	let response: Response;
	try {
		response = await fetch(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
	} catch (error) {
		throw new HttpError(`${operation} failed: no response from ${url.origin}`, null, {
			cause: error,
		});
	}
	const text = await response.text();
	if (!response.ok) {
		throw new HttpError(
			`${operation} failed with HTTP ${String(response.status)}`,
			response.status,
		);
	}
	if (text.length === 0) {
		return null;
	}
	try {
		return JSON.parse(text) as unknown;
	} catch (error) {
		throw new HttpError(`${operation} returned a body that is not JSON`, response.status, {
			cause: error,
		});
	}
}

export function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function optionalString(record: Record<string, unknown>, key: string): string | null {
	const value = record[key];
	return typeof value === 'string' ? value : null;
}
