/**
 * Server rendering of HTML documents with React's `renderToPipeableStream`,
 * once the data of the location is loaded: the response starts with the
 * status of that data, and the document is written as React produces it.
 *
 * Every document is rendered with the nonce of its request: React puts it on
 * the bootstrap module, the module preloads and the inline scripts it emits,
 * and `NonceProvider` makes it available to the components. Crawlers get the
 * complete document at once (`onAllReady`); browsers get it as soon as its
 * shell is ready. A `HEAD` request gets the status and the headers only.
 *
 * A document that fails to render before its first byte is sent, in its
 * shell or in its page, is rendered again as the 500 page, with the same
 * layout; if that fails too, the response is a plain 500 text. Rendering
 * stops after `STREAM_TIMEOUT_MS`, or as soon as the client goes away.
 */

import type { ServerResponse } from 'node:http';
import { isbot } from 'isbot';
import { renderToPipeableStream } from 'react-dom/server';
import { StaticRouter } from 'react-router';
import { createRouteDataStore } from './lib/data-store.ts';
import { NonceProvider } from './lib/nonce.tsx';
import {
	type DocumentPayload,
	dataKey,
	serialiseDocumentPayload,
	statusOf,
} from './lib/route-data.ts';
import { App } from './root.tsx';
import type { DocumentScripts } from './server/client-manifest.server.ts';

/** Time after which the rendering of a document is aborted, by default, in milliseconds. */
const STREAM_TIMEOUT_MS = 5_000;

export const HTML_CONTENT_TYPE = 'text/html; charset=utf-8';

/** Path and search of a requested location, as the router reads them. */
export interface DocumentLocation {
	readonly pathname: string;
	readonly search: string;
}

export interface DocumentRequest {
	readonly method: string;
	/**
	 * The requested location. The router and the data store both take it as
	 * it is, so the data key of the document is the router's (`dataKey`).
	 */
	readonly location: DocumentLocation;
	readonly userAgent: string | null;
	/** Aborted when the client goes away. */
	readonly signal: AbortSignal;
}

export interface DocumentRender {
	readonly nonce: string;
	readonly payload: DocumentPayload;
	readonly scripts: DocumentScripts;
	/** Sets the response headers of the document, once its status is set. */
	readonly setHeaders: (response: ServerResponse) => void;
	/** Reports an error of the render; `streaming` once part of the document is sent. */
	readonly reportError: (error: unknown, streaming: boolean) => void;
}

function sendHead(response: ServerResponse, status: number, render: DocumentRender): void {
	response.statusCode = status;
	response.setHeader('Content-Type', HTML_CONTENT_TYPE);
	render.setHeaders(response);
}

/** Plain 500 response, when no document can be rendered. */
function sendRenderFailure(response: ServerResponse, render: DocumentRender): void {
	response.statusCode = 500;
	response.setHeader('Content-Type', 'text/plain; charset=utf-8');
	response.setHeader('Cache-Control', 'no-store');
	render.setHeaders(response);
	response.end('Internal Server Error\n');
}

/** Resolves once the response is complete or closed. */
function responseDone(response: ServerResponse): Promise<void> {
	return new Promise((resolve) => {
		if (response.writableEnded) {
			resolve();
			return;
		}
		response.once('close', resolve);
	});
}

type Attempt = 'page' | 'error-page';

/** The render of the 500 page in place of `render`'s page, with the same layout. */
function errorPageRender(render: DocumentRender): DocumentRender {
	const { document, data } = render.payload;
	return {
		...render,
		payload: { document, data: { layout: data.layout, page: { kind: 'error' } } },
	};
}

function renderAttempt(
	response: ServerResponse,
	request: DocumentRequest,
	render: DocumentRender,
	attempt: Attempt,
	timeoutMs: number,
): void {
	const { payload, nonce } = render;
	const status = statusOf(payload.data.page);
	/** Part of the document is sent: errors no longer change the response. */
	let shellSent = false;
	/** An error happened before anything was sent: this render is replaced. */
	let failedBeforeShell = false;
	/** This render was given up for another one, or for no response. */
	let abandoned = false;
	const store = createRouteDataStore({
		key: dataKey(request.location),
		data: payload.data,
	});
	const waitForAllContent = request.userAgent !== null && isbot(request.userAgent);

	const stop = (): void => {
		abandon(request.signal.reason);
	};
	const timeout = setTimeout(() => {
		abort(new Error(`The document was not complete after ${timeoutMs} ms`));
	}, timeoutMs);
	const release = (): void => {
		clearTimeout(timeout);
		request.signal.removeEventListener('abort', stop);
	};
	/** Stops this render without sending it. */
	function abandon(reason?: unknown): void {
		abandoned = true;
		release();
		abort(reason);
	}
	/** Answers in place of this render: the 500 page, else a plain 500, or nothing for a gone client. */
	const replace = (): void => {
		abandon();
		if (request.signal.aborted) {
			response.destroy();
		} else if (attempt === 'page') {
			renderAttempt(response, request, errorPageRender(render), 'error-page', timeoutMs);
		} else {
			sendRenderFailure(response, render);
		}
	};
	const send = (): void => {
		if (abandoned) {
			return;
		}
		if (failedBeforeShell || request.signal.aborted) {
			replace();
			return;
		}
		shellSent = true;
		sendHead(response, status, render);
		pipe(response);
	};

	const { pipe, abort } = renderToPipeableStream(
		<NonceProvider nonce={nonce}>
			<StaticRouter location={request.location}>
				<App
					store={store}
					documentState={payload.document}
					payloadText={serialiseDocumentPayload(payload)}
					modulePreloads={render.scripts.modulePreloads}
				/>
			</StaticRouter>
		</NonceProvider>,
		{
			nonce,
			bootstrapModules: [...render.scripts.bootstrapModules],
			// Completed Suspense boundaries are written in place, never streamed
			// as hidden segments revealed by a script: the page's content is
			// part of the document as sent, whatever its size.
			progressiveChunkSize: Number.POSITIVE_INFINITY,
			...(waitForAllContent ? { onAllReady: send } : { onShellReady: send }),
			onShellError() {
				if (!abandoned) {
					replace();
				}
			},
			onError(error: unknown) {
				if (abandoned) {
					return;
				}
				if (!shellSent) {
					failedBeforeShell = true;
				}
				if (!request.signal.aborted) {
					render.reportError(error, shellSent);
				}
			},
		},
	);
	request.signal.addEventListener('abort', stop, { once: true });
	response.once('close', release);
}

export interface RenderOptions {
	/** Time after which a document still rendering is aborted, in milliseconds. */
	readonly timeoutMs?: number;
}

/** Renders the document of `request` into `response`; resolves once the response is done. */
export function renderDocument(
	response: ServerResponse,
	request: DocumentRequest,
	render: DocumentRender,
	options: RenderOptions = {},
): Promise<void> {
	if (request.method === 'HEAD') {
		sendHead(response, statusOf(render.payload.data.page), render);
		response.end();
		return Promise.resolve();
	}
	const done = responseDone(response);
	renderAttempt(response, request, render, 'page', options.timeoutMs ?? STREAM_TIMEOUT_MS);
	return done;
}
