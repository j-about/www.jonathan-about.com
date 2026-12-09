/**
 * Development server: the application of `server/app.ts`, loaded through
 * Vite's server module runner, with Vite's middleware serving the client
 * modules, React Fast Refresh and hot updates. The site router is loaded
 * again for every request, so that edits of pages, loaders and server code
 * apply without a restart. Run with `pnpm --filter @jonathan-about/web dev`;
 * variables are read from `apps/web/.env` when it exists.
 */

import { createServer as createHttpServer } from 'node:http';
import { createServer, isRunnableDevEnvironment } from 'vite';
import type { SiteRouterFactory } from '../app/server/site.server.ts';
import type { start } from './app.ts';

/**
 * Scripts of every document: Vite's client, then the application's entry.
 * Modules are served one by one, so there are no chunks of the intro to
 * preload.
 */
const DEVELOPMENT_SCRIPTS = {
	bootstrapModules: ['/@vite/client', '/app/entry.client.tsx'],
	modulePreloads: [],
	introModules: [],
} as const;

interface ServerModule {
	readonly start: typeof start;
}

interface SiteModule {
	readonly createSiteRouter: SiteRouterFactory;
}

function hasFunction<Name extends string>(
	value: unknown,
	name: Name,
): value is Readonly<Record<Name, (...parameters: never[]) => unknown>> {
	return (
		typeof value === 'object' &&
		value !== null &&
		name in value &&
		typeof Reflect.get(value, name) === 'function'
	);
}

/** Serves the website and Vite's hot update WebSocket on the same port. */
const httpServer = createHttpServer();

const vite = await createServer({
	server: { middlewareMode: true, ws: { server: httpServer } },
	appType: 'custom',
});

const environment = vite.environments.ssr;
if (environment === undefined || !isRunnableDevEnvironment(environment)) {
	throw new Error('The ssr environment of Vite cannot run modules');
}
const { runner } = environment;

const serverModule: unknown = await runner.import('/server/app.ts');
if (!hasFunction(serverModule, 'start')) {
	throw new Error('server/app.ts does not export start()');
}

await (serverModule as ServerModule).start({
	kind: 'development',
	middleware: vite.middlewares,
	scripts: DEVELOPMENT_SCRIPTS,
	server: httpServer,
	async loadSiteRouter() {
		const siteModule: unknown = await runner.import('/app/server/site.server.ts');
		if (!hasFunction(siteModule, 'createSiteRouter')) {
			throw new Error('app/server/site.server.ts does not export createSiteRouter()');
		}
		return (siteModule as SiteModule).createSiteRouter;
	},
});
