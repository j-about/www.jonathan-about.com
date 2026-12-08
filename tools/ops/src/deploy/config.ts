/**
 * Settings of the deploy job. The Dokploy settings are repository settings
 * that may not exist yet: while any is missing, the job skips. The GitHub
 * settings are the variables GitHub Actions sets in every job.
 */

import type { ServiceName } from './applications.ts';

export const DOKPLOY_SETTINGS = [
	'DOKPLOY_URL',
	'DOKPLOY_API_KEY',
	'DOKPLOY_DIRECTUS_APPLICATION_ID',
	'DOKPLOY_WEB_APPLICATION_ID',
] as const;

const GITHUB_SETTINGS = [
	'GITHUB_API_URL',
	'GITHUB_SERVER_URL',
	'GITHUB_REPOSITORY',
	'GITHUB_SHA',
	'GITHUB_RUN_ID',
	'GITHUB_RUN_ATTEMPT',
	'GITHUB_TOKEN',
] as const;

export interface DeployConfig {
	readonly dokployUrl: URL;
	readonly dokployApiKey: string;
	readonly applicationIds: Readonly<Record<ServiceName, string>>;
	readonly githubApiUrl: URL;
	readonly repository: string;
	readonly token: string;
	readonly sha: string;
	readonly runUrl: string;
	/** Unique to this workflow run attempt; identifies its Dokploy deployments. */
	readonly runMarker: string;
}

export type ConfigResult =
	| { readonly kind: 'skip'; readonly missing: readonly string[] }
	| { readonly kind: 'ready'; readonly config: DeployConfig };

export class ConfigError extends Error {
	override readonly name = 'ConfigError';
}

type Environment = Readonly<Record<string, string | undefined>>;

function value(environment: Environment, name: string): string | null {
	const raw = environment[name]?.trim();
	return raw === undefined || raw.length === 0 ? null : raw;
}

function httpsUrl(name: string, raw: string): URL {
	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		throw new ConfigError(`${name} is not a URL`);
	}
	if (url.protocol !== 'https:') {
		throw new ConfigError(`${name} must use https, so that the API key is never sent in clear`);
	}
	if (url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '') {
		throw new ConfigError(`${name} must not contain credentials, a query or a fragment`);
	}
	return url;
}

export function readConfig(environment: Environment): ConfigResult {
	const missing = DOKPLOY_SETTINGS.filter((name) => value(environment, name) === null);
	if (missing.length > 0) {
		return { kind: 'skip', missing };
	}
	const absent = GITHUB_SETTINGS.filter((name) => value(environment, name) === null);
	if (absent.length > 0) {
		throw new ConfigError(`Missing GitHub Actions variables: ${absent.join(', ')}`);
	}
	const read = (name: (typeof DOKPLOY_SETTINGS)[number] | (typeof GITHUB_SETTINGS)[number]) => {
		const found = value(environment, name);
		if (found === null) {
			throw new ConfigError(`${name} is not set`);
		}
		return found;
	};

	const sha = read('GITHUB_SHA');
	if (!/^[0-9a-f]{40}$|^[0-9a-f]{64}$/.test(sha)) {
		throw new ConfigError('GITHUB_SHA is not a full commit hash');
	}
	const repository = read('GITHUB_REPOSITORY');
	if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
		throw new ConfigError('GITHUB_REPOSITORY is not of the form owner/name');
	}
	const runId = read('GITHUB_RUN_ID');
	const runAttempt = read('GITHUB_RUN_ATTEMPT');
	const applicationIds: Record<ServiceName, string> = {
		'jonathan-about-directus': read('DOKPLOY_DIRECTUS_APPLICATION_ID'),
		'jonathan-about-web': read('DOKPLOY_WEB_APPLICATION_ID'),
	};

	return {
		kind: 'ready',
		config: {
			dokployUrl: httpsUrl('DOKPLOY_URL', read('DOKPLOY_URL')),
			dokployApiKey: read('DOKPLOY_API_KEY'),
			applicationIds,
			githubApiUrl: new URL(read('GITHUB_API_URL')),
			repository,
			token: read('GITHUB_TOKEN'),
			sha,
			runUrl: `${read('GITHUB_SERVER_URL')}/${repository}/actions/runs/${runId}/attempts/${runAttempt}`,
			runMarker: `github-actions:${repository}:run-${runId}:attempt-${runAttempt}:${sha}`,
		},
	};
}
