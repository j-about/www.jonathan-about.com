/**
 * The Dokploy applications that CI deploys, in deployment order: Directus
 * first, and the website only once Dokploy reports the Directus deployment as
 * done. With the Dokploy release CI requires (`dokploy-version.ts`), `done`
 * means that Swarm has completed the update of a service that had a running
 * container: the new Directus is healthy, so it has configured the schema and
 * seeded within its 300-second start period, and it ran through the 30-second
 * monitor period without failing. A Directus release that Swarm rolls back
 * ends as `error`, and the website is not deployed. Dokploy does not wait
 * when the service has no running container, as on its first deployment: it
 * then reports `done` once Swarm has scheduled the new container
 * (`DEPLOYMENT.md`, "Release flow").
 */

export type ServiceName = 'jonathan-about-directus' | 'jonathan-about-web';

export interface Application {
	readonly service: ServiceName;
	/** Repository variable that holds the Dokploy application ID. */
	readonly applicationIdVariable: 'DOKPLOY_DIRECTUS_APPLICATION_ID' | 'DOKPLOY_WEB_APPLICATION_ID';
	/** GitHub environment that records the application's deployments. */
	readonly environment: ServiceName;
	readonly environmentUrl: string;
	/** Paths whose changes alter the application's Docker image. */
	readonly buildInputs: readonly string[];
	/**
	 * How long CI waits for Dokploy to report the deployment as finished: the
	 * queue, the image build and Dokploy's wait for the Swarm update.
	 */
	readonly timeoutMs: number;
}

const ROOT_BUILD_INPUTS = [
	'packages',
	'package.json',
	'pnpm-lock.yaml',
	'pnpm-workspace.yaml',
	'tsconfig.base.json',
	'.dockerignore',
] as const;

const MINUTE_MS = 60_000;

export const APPLICATIONS: readonly Application[] = [
	{
		service: 'jonathan-about-directus',
		applicationIdVariable: 'DOKPLOY_DIRECTUS_APPLICATION_ID',
		environment: 'jonathan-about-directus',
		environmentUrl: 'https://directus.jonathan-about.com',
		buildInputs: ['apps/directus', ...ROOT_BUILD_INPUTS],
		timeoutMs: 30 * MINUTE_MS,
	},
	{
		service: 'jonathan-about-web',
		applicationIdVariable: 'DOKPLOY_WEB_APPLICATION_ID',
		environment: 'jonathan-about-web',
		environmentUrl: 'https://www.jonathan-about.com',
		buildInputs: ['apps/web', ...ROOT_BUILD_INPUTS],
		timeoutMs: 20 * MINUTE_MS,
	},
];

/** Interval between two reads of the Dokploy deployment list. */
export const POLL_INTERVAL_MS = 10_000;
