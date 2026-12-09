/**
 * Conversion between Node.js HTTP messages and the Web `Request` and
 * `Response` of the resource handlers (`app/server/resources.server.ts`).
 *
 * The Web request carries the method, the headers, the URL on the site's
 * origin and, for methods that have one, the body as a stream. Its signal
 * is aborted when the client goes away before the response is complete.
 * A response body is streamed to the client; when the client goes away
 * first, the rest of the body is cancelled and nothing fails.
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';

/** Request headers as `Headers`; repeated headers keep every value. */
export function requestHeaders(request: IncomingMessage): Headers {
	const headers = new Headers();
	const raw = request.rawHeaders;
	for (let index = 0; index + 1 < raw.length; index += 2) {
		const name = raw[index];
		const value = raw[index + 1];
		if (name !== undefined && value !== undefined) {
			headers.append(name, value);
		}
	}
	return headers;
}

/**
 * URL of the request on `origin`. The request target is appended to the
 * origin rather than resolved against it, so that a path starting with `//`
 * stays a path. `null` when the target does not form a valid URL.
 */
export function requestUrl(origin: string, target: string): URL | null {
	if (!target.startsWith('/')) {
		return null;
	}
	try {
		return new URL(`${origin}${target}`);
	} catch {
		return null;
	}
}

/** Aborted when the response is closed before it is complete. */
export function closeSignal(response: ServerResponse): AbortSignal {
	const controller = new AbortController();
	response.once('close', () => {
		if (!response.writableFinished) {
			controller.abort();
		}
	});
	return controller.signal;
}

export function toWebRequest(
	request: IncomingMessage,
	url: URL,
	signal: AbortSignal,
): globalThis.Request {
	const method = request.method ?? 'GET';
	const hasBody = method !== 'GET' && method !== 'HEAD';
	return new Request(url, {
		method,
		headers: requestHeaders(request),
		signal,
		...(hasBody
			? { body: Readable.toWeb(request) as ReadableStream<Uint8Array>, duplex: 'half' }
			: {}),
	});
}

/** Copies the status and the headers of `webResponse`, each `Set-Cookie` separately. */
export function copyResponseHead(response: ServerResponse, webResponse: globalThis.Response): void {
	response.statusCode = webResponse.status;
	for (const [name, value] of webResponse.headers) {
		if (name !== 'set-cookie') {
			response.setHeader(name, value);
		}
	}
	const cookies = webResponse.headers.getSetCookie();
	if (cookies.length > 0) {
		response.setHeader('Set-Cookie', cookies);
	}
}

/**
 * Writes the body of `webResponse`, none for a `HEAD` request, and ends the
 * response. Resolves once the body is sent, or as soon as the client goes
 * away (the body is then cancelled); rejects with the error of a body that
 * fails while the client is still there.
 */
export async function sendResponseBody(
	response: ServerResponse,
	webResponse: globalThis.Response,
	method: string,
): Promise<void> {
	const body = webResponse.body;
	if (response.destroyed) {
		await body?.cancel();
		return;
	}
	if (method === 'HEAD' || body === null) {
		await body?.cancel();
		response.end();
		return;
	}
	const source = Readable.fromWeb(body as NodeReadableStream<Uint8Array>);
	/** What stopped the body first: the client going away, or the body itself. */
	const interruption: { first: 'client' | 'body' | null } = { first: null };
	response.once('close', () => {
		if (!response.writableFinished) {
			interruption.first ??= 'client';
		}
	});
	source.once('error', () => {
		interruption.first ??= 'body';
	});
	try {
		await pipeline(source, response);
	} catch (error) {
		if (interruption.first !== 'client') {
			throw error;
		}
	}
}
