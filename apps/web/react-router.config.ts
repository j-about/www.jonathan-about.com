import type { Config } from '@react-router/dev/config';

/**
 * Server-rendered React Router application. The route manifest is sent with
 * the first document (`routeDiscovery: initial`), so client-side navigation
 * never asks the server which route matches a path.
 */
export default {
	appDirectory: 'app',
	buildDirectory: 'build',
	ssr: true,
	routeDiscovery: { mode: 'initial' },
} satisfies Config;
