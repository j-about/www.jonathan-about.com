/**
 * Server rendering of HTML documents, streamed with React's
 * `renderToPipeableStream` once the data of the location is loaded.
 *
 * Every document is rendered with the nonce of its request: React puts it on
 * the bootstrap module, the module preloads and the inline scripts it emits,
 * and `NonceProvider` makes it available to the components. Crawlers get the
 * complete document at once (`onAllReady`); browsers get the shell as soon as
 * it is ready. A `HEAD` request gets the status and the headers only.
 *
 * A document whose shell fails to render is rendered again as the 500 page;
 * if that fails too, the response is a plain 500 text. Rendering stops after
 * `STREAM_TIMEOUT_MS`, or as soon as the client goes away.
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

/** Time after which pending parts of a streamed document are abandoned, in milliseconds. */
export const STREAM_TIMEOUT_MS = 5_000;

export const HTML_CONTENT_TYPE = 'text/html; charset=utf-8';

export interface DocumentRequest {
	readonly method: string;
	/** Path and search of the requested location. */
	readonly location: string;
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

function renderAttempt(
	response: ServerResponse,
	request: DocumentRequest,
	render: DocumentRender,
	attempt: Attempt,
): void {
	const { payload, nonce } = render;
	let status = statusOf(payload.data.page);
	let shellSent = false;
	const store = createRouteDataStore({
		key: dataKey(new URL(request.location, 'http://localhost')),
		data: payload.data,
	});
	const waitForAllContent = request.userAgent !== null && isbot(request.userAgent);
	let timeout: ReturnType<typeof setTimeout> | undefined;
	const send = (): void => {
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
				clearTimeout(timeout);
				if (request.signal.aborted) {
					response.destroy();
				} else if (attempt === 'page') {
					renderAttempt(
						response,
						request,
						{
							...render,
							payload: {
								document: payload.document,
								data: { layout: payload.data.layout, page: { kind: 'error' } },
							},
						},
						'error-page',
					);
				} else {
					sendRenderFailure(response, render);
				}
			},
			onError(error: unknown) {
				if (!shellSent) {
					status = 500;
				}
				if (!request.signal.aborted) {
					render.reportError(error, shellSent);
				}
			},
		},
	);
	timeout = setTimeout(() => {
		abort(new Error(`The document was not complete after ${STREAM_TIMEOUT_MS} ms`));
	}, STREAM_TIMEOUT_MS + 1000);
	const stop = (): void => {
		clearTimeout(timeout);
		abort(request.signal.reason);
	};
	request.signal.addEventListener('abort', stop, { once: true });
	response.once('close', () => {
		clearTimeout(timeout);
		request.signal.removeEventListener('abort', stop);
	});
}

/** Renders the document of `request` into `response`; resolves once the response is done. */
export function renderDocument(
	response: ServerResponse,
	request: DocumentRequest,
	render: DocumentRender,
): Promise<void> {
	if (request.method === 'HEAD') {
		sendHead(response, statusOf(render.payload.data.page), render);
		response.end();
		return Promise.resolve();
	}
	const done = responseDone(response);
	renderAttempt(response, request, render, 'page');
	return done;
}
