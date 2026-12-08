/**
 * HTTP server of the website: an Express application around the React Router
 * request handler.
 *
 * Every response gets the security headers of `security-headers.server.ts`.
 * Express answers the health endpoints and, in production, the files of
 * `build/client` (hashed files under `/assets/` are immutable); React Router
 * answers everything else, see `app/routes.ts`. Logs are JSON lines on
 * standard output. On `SIGTERM` or `SIGINT` the server stops accepting
 * connections, lets running requests finish for up to ten seconds, then
 * exits.
 *
 * In production this module is the entry of the server build
 * (`build/server/index.js`) and starts the server when Node runs it. In
 * development `server/dev.ts` loads it through Vite and calls `start`.
 */

import { createServer, type Server } from 'node:http';
import { fileURLToPath } from 'node:url';
import { constants as zlibConstants } from 'node:zlib';
import { createRequestHandler } from '@react-router/express';
import compression from 'compression';
import express, { type ErrorRequestHandler, type RequestHandler } from 'express';
import { RouterContextProvider, type ServerBuild } from 'react-router';
import { requestStateContext, type ServerServices, servicesContext } from '../app/context.ts';
import {
	CONTENT_MAX_AGE_MS,
	CONTENT_RETRY_DELAY_MS,
	createContentService,
	memoiseReader,
} from '../app/server/content.server.ts';
import { NON_DOCUMENT_POLICY } from '../app/server/csp.server.ts';
import { createDirectusGateway } from '../app/server/directus.server.ts';
import { readEnvironment, type WebEnvironment } from '../app/server/environment.server.ts';
import { ConfigurationError } from '../app/server/errors.server.ts';
import { createLogger, errorFields, type Logger, loggablePath } from '../app/server/log.server.ts';
import { SECURITY_HEADERS } from '../app/server/security-headers.server.ts';
import {
	createNonce,
	isValidPreviewCookie,
	PREVIEW_COOKIE,
	readCookie,
} from '../app/server/tokens.server.ts';

/** Timeout of each content request to Directus, in milliseconds. */
const DIRECTUS_TIMEOUT_MS = 5_000;

/** Timeout of the Directus ping of `/readyz`, in milliseconds. */
const READINESS_TIMEOUT_MS = 2_000;

/** Time running requests get to finish after a stop signal, in milliseconds. */
const SHUTDOWN_GRACE_MS = 10_000;

/** Paths of the health endpoints, logged at debug level only. */
const HEALTH_PATHS = new Set(['/healthz', '/readyz']);

/**
 * The React Router server build. Its module declares optional properties as
 * possibly `undefined`; they are copied only when set, as `ServerBuild`
 * declares them optional.
 */
async function loadServerBuild(): Promise<ServerBuild> {
	const build = await import('virtual:react-router/server-build');
	return {
		entry: build.entry,
		routes: build.routes,
		assets: build.assets,
		publicPath: build.publicPath,
		assetsBuildDirectory: build.assetsBuildDirectory,
		future: build.future,
		ssr: build.ssr,
		isSpaMode: build.isSpaMode,
		prerender: build.prerender,
		routeDiscovery: build.routeDiscovery,
		...(build.basename === undefined ? {} : { basename: build.basename }),
		...(build.unstable_apiServerOrigin === undefined
			? {}
			: { unstable_apiServerOrigin: build.unstable_apiServerOrigin }),
		...(build.unstable_apiOnly === undefined ? {} : { unstable_apiOnly: build.unstable_apiOnly }),
		...(build.unstable_getCriticalCss === undefined
			? {}
			: { unstable_getCriticalCss: build.unstable_getCriticalCss }),
		...(build.allowedActionOrigins === undefined
			? {}
			: { allowedActionOrigins: build.allowedActionOrigins }),
	};
}

export function createServices(environment: WebEnvironment, logger: Logger): ServerServices {
	const directus = createDirectusGateway({
		baseUrl: environment.directusInternalUrl,
		token: environment.directusToken,
		timeoutMs: DIRECTUS_TIMEOUT_MS,
	});
	const content = createContentService({
		gateway: directus,
		logger,
		maxAgeMs: CONTENT_MAX_AGE_MS,
		retryDelayMs: CONTENT_RETRY_DELAY_MS,
	});
	return { environment, logger, content, directus, now: Date.now };
}

/** Logs one line per response: method, path without query string, status and duration. */
function requestLogger(logger: Logger): RequestHandler {
	const httpLogger = logger.child({ module: 'http' });
	return (request, response, next) => {
		const startedAt = performance.now();
		const path = request.path;
		response.on('finish', () => {
			const fields = {
				method: request.method,
				path: loggablePath(path),
				status: response.statusCode,
				durationMs: Math.round(performance.now() - startedAt),
			};
			if (HEALTH_PATHS.has(path)) {
				httpLogger.debug('Request', fields);
			} else if (response.statusCode >= 500) {
				httpLogger.error('Request', fields);
			} else {
				httpLogger.info('Request', fields);
			}
		});
		next();
	};
}

function setNonDocumentPolicy(response: express.Response): void {
	response.setHeader('Content-Security-Policy', NON_DOCUMENT_POLICY);
}

export interface WebAppOptions {
	readonly services: ServerServices;
	/** Directory of the client build, served as static files; `null` when Vite serves them. */
	readonly clientDirectory: string | null;
	/** Vite's development middleware. */
	readonly developmentMiddleware?: RequestHandler;
}

export function createWebApp(options: WebAppOptions): express.Express {
	const { services, clientDirectory } = options;
	const { environment, logger } = services;
	const app = express();
	app.disable('x-powered-by');

	app.use((_request, response, next) => {
		response.set(SECURITY_HEADERS);
		next();
	});
	app.use(requestLogger(logger));
	app.use(
		compression({
			brotli: { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 5 } },
		}),
	);

	app.get('/healthz', (_request, response) => {
		setNonDocumentPolicy(response);
		response.set('Cache-Control', 'no-store').json({ status: 'ok' });
	});
	app.get('/readyz', async (_request, response) => {
		setNonDocumentPolicy(response);
		response.set('Cache-Control', 'no-store');
		if (await services.directus.ping(READINESS_TIMEOUT_MS)) {
			response.json({ status: 'ready' });
		} else {
			response.status(503).json({ status: 'unavailable' });
		}
	});

	if (options.developmentMiddleware !== undefined) {
		app.use(options.developmentMiddleware);
	}
	if (clientDirectory !== null) {
		app.use(
			'/assets',
			express.static(`${clientDirectory}/assets`, {
				immutable: true,
				maxAge: '1y',
				index: false,
				redirect: false,
				setHeaders: setNonDocumentPolicy,
			}),
		);
		app.use(
			express.static(clientDirectory, {
				maxAge: '1h',
				index: false,
				redirect: false,
				setHeaders: setNonDocumentPolicy,
			}),
		);
	}

	app.use(
		createRequestHandler({
			build: loadServerBuild,
			mode: environment.nodeEnv,
			getLoadContext(request) {
				const cookie = readCookie(request.get('Cookie') ?? null, PREVIEW_COOKIE);
				const preview =
					cookie !== null && isValidPreviewCookie(cookie, environment.previewToken, services.now());
				const context = new RouterContextProvider();
				context.set(servicesContext, services);
				context.set(requestStateContext, {
					nonce: createNonce(),
					preview,
					content: memoiseReader(services.content.reader(preview)),
				});
				return context;
			},
		}),
	);

	const errorHandler: ErrorRequestHandler = (error: unknown, request, response, next) => {
		logger.error('Unhandled request error', {
			method: request.method,
			path: loggablePath(request.path),
			error: errorFields(error),
		});
		if (response.headersSent) {
			next(error);
			return;
		}
		setNonDocumentPolicy(response);
		response
			.status(500)
			.set('Cache-Control', 'no-store')
			.type('text/plain')
			.send('Internal Server Error\n');
	};
	app.use(errorHandler);
	return app;
}

export interface StartOptions {
	readonly clientDirectory: string | null;
	readonly developmentMiddleware?: RequestHandler;
}

/**
 * Validates the environment, then serves the website until a stop signal.
 * An invalid environment is logged (variable names and problems, never
 * values) and ends the process with status 1.
 */
export async function start(options: StartOptions): Promise<Server> {
	const logger = createLogger({ fields: { component: 'web' } });
	process.on('unhandledRejection', (reason) => {
		logger.error('Unhandled promise rejection', { error: errorFields(reason) });
	});
	process.on('uncaughtException', (error) => {
		logger.error('Uncaught exception', { error: errorFields(error) });
		process.exit(1);
	});

	let environment: WebEnvironment;
	try {
		environment = readEnvironment(process.env);
	} catch (error) {
		if (error instanceof ConfigurationError) {
			logger.error(error.message, { variables: error.variables });
			process.exit(1);
		}
		throw error;
	}

	const services = createServices(environment, logger);
	const app = createWebApp({
		services,
		clientDirectory: options.clientDirectory,
		...(options.developmentMiddleware === undefined
			? {}
			: { developmentMiddleware: options.developmentMiddleware }),
	});
	const server = createServer(app);

	await new Promise<void>((resolve, reject) => {
		server.once('error', reject);
		server.listen(environment.port, () => {
			server.off('error', reject);
			resolve();
		});
	});
	logger.info('Server listening', { port: environment.port, nodeEnv: environment.nodeEnv });

	let stopping = false;
	const stop = (signal: NodeJS.Signals): void => {
		if (stopping) {
			return;
		}
		stopping = true;
		logger.info('Server stopping', { signal });
		const forceTimer = setTimeout(() => {
			logger.warn('Closing open connections', { graceMs: SHUTDOWN_GRACE_MS });
			server.closeAllConnections();
		}, SHUTDOWN_GRACE_MS);
		forceTimer.unref();
		server.close((error) => {
			clearTimeout(forceTimer);
			if (error !== undefined) {
				logger.error('Server stop failed', { error: errorFields(error) });
				process.exit(1);
			}
			logger.info('Server stopped');
			process.exit(0);
		});
		server.closeIdleConnections();
	};
	process.once('SIGTERM', stop);
	process.once('SIGINT', stop);
	return server;
}

if (import.meta.main) {
	await start({ clientDirectory: fileURLToPath(new URL('../client', import.meta.url)) });
}
