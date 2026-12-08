/**
 * Development server: the application of `server/app.ts`, loaded through
 * Vite, with Vite's middleware serving the client modules and hot updates.
 * Run with `pnpm --filter @jonathan-about/web dev`; variables are read from
 * `apps/web/.env` when it exists.
 */

import { createServer } from 'vite';

interface ServerModule {
	start(options: {
		readonly clientDirectory: null;
		readonly developmentMiddleware: unknown;
	}): Promise<unknown>;
}

function isServerModule(value: unknown): value is ServerModule {
	return (
		typeof value === 'object' &&
		value !== null &&
		'start' in value &&
		typeof value.start === 'function'
	);
}

const vite = await createServer({
	server: { middlewareMode: true },
	appType: 'custom',
});

const serverModule: unknown = await vite.ssrLoadModule('./server/app.ts');
if (!isServerModule(serverModule)) {
	throw new Error('server/app.ts does not export start()');
}
await serverModule.start({ clientDirectory: null, developmentMiddleware: vite.middlewares });
