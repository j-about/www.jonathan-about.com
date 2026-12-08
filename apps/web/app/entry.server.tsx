/**
 * Server rendering of HTML documents, streamed with React's
 * `renderToPipeableStream`.
 *
 * Every document is rendered with the nonce of its request: React and React
 * Router put it on the scripts they emit, and `NonceProvider` makes it
 * available to the components. Crawlers get the complete document at once
 * (`onAllReady`); browsers get the shell as soon as it is ready.
 */

import { PassThrough } from 'node:stream';
import { createReadableStreamFromReadable } from '@react-router/node';
import { isbot } from 'isbot';
import { renderToPipeableStream } from 'react-dom/server';
import {
	type EntryContext,
	type HandleErrorFunction,
	type RouterContextProvider,
	ServerRouter,
} from 'react-router';
import { requestStateContext, servicesContext } from './context.ts';
import { NonceProvider } from './lib/nonce.tsx';
import { errorFields, loggablePath } from './server/log.server.ts';

/** Time after which pending parts of a streamed document are abandoned, in milliseconds. */
export const streamTimeout = 5_000;

const HTML_CONTENT_TYPE = 'text/html; charset=utf-8';

export default function handleRequest(
	request: Request,
	responseStatusCode: number,
	responseHeaders: Headers,
	routerContext: EntryContext,
	loadContext: RouterContextProvider,
): Promise<Response> | Response {
	responseHeaders.set('Content-Type', HTML_CONTENT_TYPE);
	if (request.method.toUpperCase() === 'HEAD') {
		return new Response(null, { status: responseStatusCode, headers: responseHeaders });
	}

	const { nonce } = loadContext.get(requestStateContext);
	const logger = loadContext.get(servicesContext).logger;
	const userAgent = request.headers.get('user-agent');
	const waitForAllContent = (userAgent !== null && isbot(userAgent)) || routerContext.isSpaMode;

	return new Promise((resolve, reject) => {
		let status = responseStatusCode;
		let shellRendered = false;
		let timeoutId: ReturnType<typeof setTimeout> | undefined = setTimeout(() => {
			abort();
		}, streamTimeout + 1000);

		const respond = (): void => {
			shellRendered = true;
			const body = new PassThrough({
				final(callback) {
					clearTimeout(timeoutId);
					timeoutId = undefined;
					callback();
				},
			});
			pipe(body);
			resolve(
				new Response(createReadableStreamFromReadable(body), {
					headers: responseHeaders,
					status,
				}),
			);
		};

		const { pipe, abort } = renderToPipeableStream(
			<NonceProvider nonce={nonce}>
				<ServerRouter context={routerContext} url={request.url} nonce={nonce} />
			</NonceProvider>,
			{
				nonce,
				...(waitForAllContent ? { onAllReady: respond } : { onShellReady: respond }),
				onShellError(error: unknown) {
					reject(error);
				},
				onError(error: unknown) {
					status = 500;
					if (shellRendered) {
						logger.error('Streaming render failed', {
							path: loggablePath(new URL(request.url).pathname),
							error: errorFields(error),
						});
					}
				},
			},
		);
	});
}

/** Logs server errors of loaders, actions and rendering; aborted requests are not errors. */
export const handleError: HandleErrorFunction = (error, { request, context }) => {
	if (request.signal.aborted) {
		return;
	}
	context.get(servicesContext).logger.error('Request failed', {
		method: request.method,
		path: loggablePath(new URL(request.url).pathname),
		error: errorFields(error),
	});
};
