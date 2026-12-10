/**
 * HTTP server of the website: an Express application around the site router
 * (`app/server/site.server.ts`).
 *
 * Every response gets the security headers of `security-headers.server.ts`.
 * Express answers the health endpoints and, in production, the files of
 * `build/client` (hashed files under `/assets/` are immutable; precompressed
 * variants are preferred, see `app/server/static.server.ts`); the site router
 * answers everything else: resource endpoints, route data and documents.
 * Logs are JSON lines on standard output. On `SIGTERM` or `SIGINT` the server
 * stops accepting connections, lets running requests finish for up to ten
 * seconds, then exits.
 *
 * In production this module is the entry of the server build
 * (`build/server/index.js`) and starts the server when Node runs it. In
 * development `server/dev.ts` loads it through Vite and calls `start`.
 */

import { createServer, type Server, STATUS_CODES } from 'node:http';
import { fileURLToPath } from 'node:url';
import { constants as zlibConstants } from 'node:zlib';
import compression from 'compression';
import express, { type ErrorRequestHandler, type RequestHandler } from 'express';
import {
	type DocumentScripts,
	documentScripts,
	readClientManifest,
} from '../app/server/client-manifest.server.ts';
import {
	CONTENT_MAX_AGE_MS,
	CONTENT_RETRY_DELAY_MS,
	createContentService,
} from '../app/server/content.server.ts';
import { NON_DOCUMENT_POLICY } from '../app/server/csp.server.ts';
import { createDirectusGateway } from '../app/server/directus.server.ts';
import {
	environmentSecrets,
	readEnvironment,
	type WebEnvironment,
} from '../app/server/environment.server.ts';
import { ConfigurationError } from '../app/server/errors.server.ts';
import { createLogger, errorFields, type Logger, loggablePath } from '../app/server/log.server.ts';
import type { ServerServices } from '../app/server/scope.server.ts';
import { SECURITY_HEADERS } from '../app/server/security-headers.server.ts';
import { createSiteRouter, type SiteRouterFactory } from '../app/server/site.server.ts';
import { clientFiles } from '../app/server/static.server.ts';

/** Timeout of each content request to Directus, in milliseconds. */
const DIRECTUS_TIMEOUT_MS = 5_000;

/** Timeout of the Directus ping of `/readyz`, in milliseconds. */
const READINESS_TIMEOUT_MS = 2_000;

/** Time running requests get to finish after a stop signal, in milliseconds. */
const SHUTDOWN_GRACE_MS = 10_000;

/** Paths of the health endpoints, logged at debug level only. */
const HEALTH_PATHS = new Set(['/healthz', '/readyz']);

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

/**
 * Logs one record per response: method, path as `loggablePath` writes it
 * (without query string or `secrets`), status and duration, at debug level
 * for the health checks, at error level for a 5xx status and at info level
 * otherwise.
 */
function requestLogger(logger: Logger, secrets: readonly string[]): RequestHandler {
	const httpLogger = logger.child({ module: 'http' });
	return (request, response, next) => {
		const startedAt = performance.now();
		const path = request.path;
		response.on('finish', () => {
			const fields = {
				method: request.method,
				path: loggablePath(path, secrets),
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

/** The 4xx status an error carries (`status` or `statusCode`), `null` for any other error. */
export function clientErrorStatus(error: unknown): number | null {
	if (typeof error !== 'object' || error === null) {
		return null;
	}
	for (const field of ['status', 'statusCode']) {
		const value: unknown = Reflect.get(error, field);
		if (typeof value === 'number' && Number.isInteger(value) && value >= 400 && value <= 499) {
			return value;
		}
	}
	return null;
}

/** Production: the files of the client build and the scripts of its documents. */
export interface BuildClient {
	readonly kind: 'build';
	readonly files: RequestHandler;
	readonly scripts: DocumentScripts;
}

/** Development: Vite's middleware serves the modules and hot updates. */
export interface DevelopmentClient {
	readonly kind: 'development';
	readonly middleware: RequestHandler;
	readonly scripts: DocumentScripts;
	/** Loads the site router for each request, so that edits apply without a restart. */
	readonly loadSiteRouter: () => Promise<SiteRouterFactory>;
	/**
	 * HTTP server to listen with, created before Vite so that Vite's hot
	 * update WebSocket shares its port and the `'self'` of `connect-src`.
	 */
	readonly server: Server;
}

export interface WebAppOptions {
	readonly services: ServerServices;
	readonly client: BuildClient | DevelopmentClient;
}

export function createWebApp(options: WebAppOptions): express.Express {
	const { services, client } = options;
	const { logger } = services;
	const secrets = environmentSecrets(services.environment);
	const app = express();
	app.disable('x-powered-by');

	app.use((_request, response, next) => {
		response.set(SECURITY_HEADERS);
		next();
	});
	app.use(requestLogger(logger, secrets));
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

	const siteOptions = { services, scripts: client.scripts };
	if (client.kind === 'build') {
		app.use(client.files);
		app.use(createSiteRouter(siteOptions));
	} else {
		const { loadSiteRouter } = client;
		app.use(client.middleware);
		app.use((request, response, next) => {
			loadSiteRouter().then((factory) => {
				factory(siteOptions)(request, response, next);
			}, next);
		});
	}

	// A client error (a request Express cannot handle, 4xx) is answered with
	// its status and only logged as a request; anything else is a 500.
	const errorHandler: ErrorRequestHandler = (error: unknown, request, response, next) => {
		const clientStatus = clientErrorStatus(error);
		if (clientStatus === null) {
			logger.error('Unhandled request error', {
				method: request.method,
				path: loggablePath(request.path, secrets),
				error: errorFields(error),
			});
		}
		if (response.headersSent) {
			next(error);
			return;
		}
		const status = clientStatus ?? 500;
		setNonDocumentPolicy(response);
		response
			.status(status)
			.set('Cache-Control', 'no-store')
			.type('text/plain')
			.send(`${STATUS_CODES[status] ?? 'Error'}\n`);
	};
	app.use(errorHandler);
	return app;
}

/** Where the client comes from: a build directory, or Vite in development. */
export type StartOptions =
	| { readonly kind: 'build'; readonly clientDirectory: string }
	| DevelopmentClient;

async function buildClient(clientDirectory: string): Promise<BuildClient> {
	return {
		kind: 'build',
		files: await clientFiles(clientDirectory),
		scripts: documentScripts(await readClientManifest(clientDirectory)),
	};
}

/**
 * Validates the environment and reads the client build, then serves the
 * website until a stop signal. An invalid environment is logged (variable
 * names and problems, never values) and ends the process with status 1, as
 * does a client build that cannot be read.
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

	let client: BuildClient | DevelopmentClient;
	try {
		client = options.kind === 'build' ? await buildClient(options.clientDirectory) : options;
	} catch (error) {
		logger.error('The client build cannot be read', { error: errorFields(error) });
		process.exit(1);
	}

	const services = createServices(environment, logger);
	const app = createWebApp({ services, client });
	const server = client.kind === 'development' ? client.server : createServer();
	server.on('request', app);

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
	await start({
		kind: 'build',
		clientDirectory: fileURLToPath(new URL('../client', import.meta.url)),
	});
}
