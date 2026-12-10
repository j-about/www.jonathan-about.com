import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { APPLICATIONS, type Application } from '../src/deploy/applications.ts';
import { ConfigError, type DeployConfig, readConfig } from '../src/deploy/config.ts';
import { type DokployApi, DokployClient, type DokployDeployment } from '../src/deploy/dokploy.ts';
import {
	dokployVersionProblem,
	MINIMUM_DOKPLOY_VERSION,
	parseDokployVersion,
} from '../src/deploy/dokploy-version.ts';
import { GitCli, type GitHistory } from '../src/deploy/git.ts';
import { type DeploymentStatus, type GitHubApi, GitHubClient } from '../src/deploy/github.ts';
import { HttpError } from '../src/deploy/http.ts';
import { deployChangedApplications, planDeployment, type Reporter } from '../src/deploy/run.ts';

const SHA = 'a'.repeat(64);
const OLD_SHA = 'b'.repeat(64);
const API_KEY = 'dokploy-api-key-value';

const GITHUB_ENV = {
	GITHUB_API_URL: 'https://api.github.com',
	GITHUB_SERVER_URL: 'https://github.com',
	GITHUB_REPOSITORY: 'j-about/www.jonathan-about.com',
	GITHUB_SHA: SHA,
	GITHUB_RUN_ID: '42',
	GITHUB_RUN_ATTEMPT: '2',
	GITHUB_TOKEN: 'github-token-value',
};

const DOKPLOY_ENV = {
	DOKPLOY_URL: 'https://dokploy.example.com',
	DOKPLOY_API_KEY: API_KEY,
	DOKPLOY_DIRECTUS_APPLICATION_ID: 'directus-app',
	DOKPLOY_WEB_APPLICATION_ID: 'web-app',
};

function readyConfig(): DeployConfig {
	const result = readConfig({ ...GITHUB_ENV, ...DOKPLOY_ENV });
	if (result.kind !== 'ready') {
		throw new Error('expected a ready configuration');
	}
	return result.config;
}

describe('readConfig', () => {
	it('skips while any Dokploy setting is missing or empty', () => {
		expect(readConfig({ ...GITHUB_ENV })).toEqual({
			kind: 'skip',
			missing: [
				'DOKPLOY_URL',
				'DOKPLOY_API_KEY',
				'DOKPLOY_DIRECTUS_APPLICATION_ID',
				'DOKPLOY_WEB_APPLICATION_ID',
			],
		});
		expect(readConfig({ ...GITHUB_ENV, ...DOKPLOY_ENV, DOKPLOY_API_KEY: '  ' })).toEqual({
			kind: 'skip',
			missing: ['DOKPLOY_API_KEY'],
		});
	});

	it('reads every setting and derives a marker unique to the run attempt', () => {
		const config = readyConfig();
		expect(config.applicationIds).toEqual({
			'jonathan-about-directus': 'directus-app',
			'jonathan-about-web': 'web-app',
		});
		expect(config.runUrl).toBe(
			'https://github.com/j-about/www.jonathan-about.com/actions/runs/42/attempts/2',
		);
		expect(config.runMarker).toBe(
			`github-actions:j-about/www.jonathan-about.com:run-42:attempt-2:${SHA}`,
		);
	});

	it('refuses a Dokploy URL that would expose the API key', () => {
		for (const url of [
			'http://dokploy.example.com',
			'https://user:pass@dokploy.example.com',
			'not a url',
		]) {
			expect(() => readConfig({ ...GITHUB_ENV, ...DOKPLOY_ENV, DOKPLOY_URL: url })).toThrow(
				ConfigError,
			);
		}
	});

	it('names missing GitHub variables and rejects malformed ones, never printing values', () => {
		expect(() => readConfig({ ...DOKPLOY_ENV })).toThrow(/GITHUB_API_URL/);
		expect(() => readConfig({ ...GITHUB_ENV, ...DOKPLOY_ENV, GITHUB_SHA: 'abc' })).toThrow(
			'GITHUB_SHA is not a full commit hash',
		);
	});
});

function fakeGit(overrides: Partial<GitHistory> = {}): GitHistory {
	return {
		hasCommit: () => true,
		isAncestor: () => false,
		changed: () => true,
		...overrides,
	};
}

const directus = APPLICATIONS[0] as Application;

describe('planDeployment', () => {
	it('deploys when nothing was deployed yet', () => {
		expect(planDeployment(directus, null, SHA, fakeGit()).action).toBe('deploy');
	});

	it('skips the commit that is already deployed and commits older than the deployed one', () => {
		expect(planDeployment(directus, SHA, SHA, fakeGit()).action).toBe('skip');
		expect(planDeployment(directus, OLD_SHA, SHA, fakeGit({ isAncestor: () => true }))).toEqual({
			action: 'skip',
			reason: `a newer commit, ${OLD_SHA}, is already deployed`,
		});
	});

	it('deploys when the deployed commit is not in the history', () => {
		expect(planDeployment(directus, OLD_SHA, SHA, fakeGit({ hasCommit: () => false })).action).toBe(
			'deploy',
		);
	});

	it('compares the build inputs of the application only', () => {
		const seen: (readonly string[])[] = [];
		const git = fakeGit({
			changed: (_from, _to, paths) => {
				seen.push(paths);
				return false;
			},
		});
		expect(planDeployment(directus, OLD_SHA, SHA, git).action).toBe('skip');
		expect(seen).toEqual([directus.buildInputs]);
		expect(directus.buildInputs).toContain('apps/directus');
		expect(directus.buildInputs).not.toContain('apps/web');
	});
});

interface Recorded {
	readonly statuses: { id: number; status: DeploymentStatus }[];
	readonly created: { sha: string; environment: string }[];
	readonly triggered: { applicationId: string; title: string; description: string }[];
	readonly messages: string[];
	versionReads: number;
}

function harness(options: {
	lastSuccessful?: Record<string, string | null>;
	dokployStatuses?: Record<string, readonly string[]>;
	dokployVersion?: string;
	failures?: Partial<Record<'deployments' | 'deploy' | 'version', HttpError>>;
	git?: Partial<GitHistory>;
}) {
	const recorded: Recorded = {
		statuses: [],
		created: [],
		triggered: [],
		messages: [],
		versionReads: 0,
	};
	let clock = 0;
	let nextId = 1;
	const polls = new Map<string, number>();
	let failuresLeft = 1;

	const github: GitHubApi = {
		lastSuccessfulSha: async (environment) => options.lastSuccessful?.[environment] ?? null,
		createDeployment: async (sha, environment) => {
			recorded.created.push({ sha, environment });
			return nextId++;
		},
		setStatus: async (id, status) => {
			recorded.statuses.push({ id, status });
		},
	};
	const dokploy: DokployApi = {
		version: async () => {
			recorded.versionReads += 1;
			if (options.failures?.version !== undefined) {
				throw options.failures.version;
			}
			return options.dokployVersion ?? 'v0.31.9';
		},
		deploy: async (applicationId, title, description) => {
			if (options.failures?.deploy !== undefined) {
				throw options.failures.deploy;
			}
			recorded.triggered.push({ applicationId, title, description });
		},
		deployments: async (applicationId): Promise<DokployDeployment[]> => {
			if (options.failures?.deployments !== undefined && failuresLeft > 0) {
				failuresLeft -= 1;
				throw options.failures.deployments;
			}
			const sequence = options.dokployStatuses?.[applicationId] ?? ['running', 'done'];
			const poll = polls.get(applicationId) ?? 0;
			polls.set(applicationId, poll + 1);
			const trigger = recorded.triggered.find((entry) => entry.applicationId === applicationId);
			const other: DokployDeployment = {
				deploymentId: `${applicationId}-manual`,
				title: 'Manual deployment',
				description: '',
				status: 'done',
				errorMessage: null,
				createdAt: null,
			};
			if (poll === 0 || trigger === undefined) {
				return [other];
			}
			const status = sequence[Math.min(poll - 1, sequence.length - 1)] ?? 'running';
			return [
				{
					deploymentId: `${applicationId}-1`,
					title: trigger.title,
					description: trigger.description,
					status,
					errorMessage: status === 'error' ? 'secret build output' : null,
					createdAt: null,
				},
				other,
			];
		},
	};
	const reporter: Reporter = {
		info: (message) => recorded.messages.push(message),
		warning: (message) => recorded.messages.push(`warning: ${message}`),
		error: (message) => recorded.messages.push(`error: ${message}`),
	};
	return {
		recorded,
		dependencies: {
			github,
			dokploy,
			git: fakeGit(options.git),
			reporter,
			sleep: async (milliseconds: number) => {
				clock += milliseconds;
			},
			now: () => clock,
			pollIntervalMs: 10_000,
		},
	};
}

describe('deployChangedApplications', () => {
	it('deploys Directus, then the website, and records each GitHub deployment', async () => {
		const config = readyConfig();
		const { recorded, dependencies } = harness({});
		const outcomes = await deployChangedApplications(config, dependencies);
		expect(outcomes.map((outcome) => [outcome.service, outcome.result])).toEqual([
			['jonathan-about-directus', 'deployed'],
			['jonathan-about-web', 'deployed'],
		]);
		expect(recorded.created).toEqual([
			{ sha: SHA, environment: 'jonathan-about-directus' },
			{ sha: SHA, environment: 'jonathan-about-web' },
		]);
		expect(recorded.triggered.map((entry) => entry.applicationId)).toEqual([
			'directus-app',
			'web-app',
		]);
		expect(recorded.triggered[0]?.description).toBe(config.runMarker);
		expect(recorded.statuses.map((entry) => [entry.id, entry.status.state])).toEqual([
			[1, 'in_progress'],
			[1, 'success'],
			[2, 'in_progress'],
			[2, 'success'],
		]);
		expect(recorded.statuses[0]?.status.logUrl).toBe(config.runUrl);
		expect(recorded.versionReads).toBe(1);
		expect(recorded.messages[1]).toBe('Dokploy 0.31.9');
	});

	it('deploys nothing with a Dokploy release that reports done before the new container serves', async () => {
		const { recorded, dependencies } = harness({ dokployVersion: 'v0.31.7' });
		const outcomes = await deployChangedApplications(readyConfig(), dependencies);
		expect(outcomes).toEqual([
			{
				service: 'jonathan-about-directus',
				result: 'failed',
				detail:
					'Dokploy 0.31.7 is older than 0.31.8: it reports a deployment as done before Swarm has started the new container; update Dokploy to 0.31.8 or later',
			},
			{
				service: 'jonathan-about-web',
				result: 'not attempted',
				detail: 'jonathan-about-directus failed',
			},
		]);
		expect(recorded.triggered).toEqual([]);
		expect(recorded.created).toEqual([]);
		expect(recorded.messages.at(-1)).toMatch(/^error: jonathan-about-directus: Dokploy 0\.31\.7/);
	});

	it('deploys nothing when the Dokploy version cannot be read', async () => {
		const { recorded, dependencies } = harness({
			failures: {
				version: new HttpError('Dokploy settings.getDokployVersion failed with HTTP 401', 401),
			},
		});
		const outcomes = await deployChangedApplications(readyConfig(), dependencies);
		expect(outcomes.map((outcome) => outcome.result)).toEqual(['failed', 'not attempted']);
		expect(outcomes[0]?.detail).toBe(
			'Could not read the Dokploy version: Dokploy settings.getDokployVersion failed with HTTP 401',
		);
		expect(recorded.triggered).toEqual([]);
		expect(recorded.created).toEqual([]);
	});

	it('checks the Dokploy version before the first application it deploys, and only then', async () => {
		const webOnly = harness({
			dokployVersion: 'v0.31.7',
			lastSuccessful: { 'jonathan-about-directus': OLD_SHA, 'jonathan-about-web': OLD_SHA },
			git: { changed: (_from, _to, paths) => paths.includes('apps/web') },
		});
		const outcomes = await deployChangedApplications(readyConfig(), webOnly.dependencies);
		expect(outcomes.map((outcome) => outcome.result)).toEqual(['skipped', 'failed']);
		expect(webOnly.recorded.triggered).toEqual([]);

		const nothing = harness({
			dokployVersion: 'v0.31.7',
			lastSuccessful: { 'jonathan-about-directus': SHA, 'jonathan-about-web': SHA },
		});
		const skipped = await deployChangedApplications(readyConfig(), nothing.dependencies);
		expect(skipped.map((outcome) => outcome.result)).toEqual(['skipped', 'skipped']);
		expect(nothing.recorded.versionReads).toBe(0);
	});

	it('deploys only the applications whose build inputs changed', async () => {
		const { recorded, dependencies } = harness({
			lastSuccessful: { 'jonathan-about-directus': OLD_SHA, 'jonathan-about-web': OLD_SHA },
			git: { changed: (_from, _to, paths) => paths.includes('apps/web') },
		});
		const outcomes = await deployChangedApplications(readyConfig(), dependencies);
		expect(outcomes.map((outcome) => outcome.result)).toEqual(['skipped', 'deployed']);
		expect(recorded.triggered.map((entry) => entry.applicationId)).toEqual(['web-app']);
	});

	it('does not deploy the website when the Directus deployment fails, and keeps Dokploy logs out of CI', async () => {
		const { recorded, dependencies } = harness({
			dokployStatuses: { 'directus-app': ['running', 'error'] },
		});
		const outcomes = await deployChangedApplications(readyConfig(), dependencies);
		expect(outcomes.map((outcome) => outcome.result)).toEqual(['failed', 'not attempted']);
		expect(recorded.triggered.map((entry) => entry.applicationId)).toEqual(['directus-app']);
		expect(recorded.statuses.at(-1)?.status.state).toBe('failure');
		expect(recorded.messages.join('\n')).not.toContain('secret build output');
	});

	it('fails with an error status when Dokploy reports nothing before the timeout', async () => {
		const { recorded, dependencies } = harness({
			dokployStatuses: { 'directus-app': ['running'] },
		});
		const outcomes = await deployChangedApplications(readyConfig(), dependencies);
		expect(outcomes[0]).toEqual({
			service: 'jonathan-about-directus',
			result: 'failed',
			detail: 'Dokploy reported no result within 30 minutes (last status: running)',
		});
		expect(recorded.statuses.at(-1)?.status.state).toBe('error');
	});

	it('keeps polling through transient errors and stops on permanent ones', async () => {
		const transient = harness({ failures: { deployments: new HttpError('busy', 503) } });
		const outcomes = await deployChangedApplications(readyConfig(), transient.dependencies);
		expect(outcomes.map((outcome) => outcome.result)).toEqual(['deployed', 'deployed']);
		expect(transient.recorded.messages).toContain('warning: busy; retrying');

		const permanent = harness({ failures: { deploy: new HttpError('denied', 401) } });
		const failed = await deployChangedApplications(readyConfig(), permanent.dependencies);
		expect(failed.map((outcome) => outcome.result)).toEqual(['failed', 'not attempted']);
		expect(permanent.recorded.statuses.at(-1)?.status).toMatchObject({
			state: 'error',
			description: 'denied',
		});
	});
});

type Call = { url: string; init: RequestInit };

function fakeFetch(responses: readonly Response[]) {
	const calls: Call[] = [];
	let index = 0;
	const fetch = async (input: URL, init: RequestInit): Promise<Response> => {
		calls.push({ url: input.href, init });
		const response = responses[index];
		index += 1;
		if (response === undefined) {
			throw new Error('unexpected request');
		}
		return response;
	};
	return { fetch, calls };
}

function header(call: Call | undefined, name: string): string | null {
	return new Headers(call?.init.headers).get(name);
}

describe('dokployVersionProblem', () => {
	it('accepts 0.31.8 and every later release', () => {
		expect(MINIMUM_DOKPLOY_VERSION).toEqual({ major: 0, minor: 31, patch: 8 });
		for (const version of [
			'v0.31.8',
			'0.31.8',
			'v0.31.10',
			'v0.32.0',
			'v1.0.0',
			'v0.32.0-canary.1',
		]) {
			expect(dokployVersionProblem(version)).toBeNull();
		}
	});

	it('refuses earlier releases and answers that are not a release number', () => {
		expect(dokployVersionProblem('v0.31.7')).toMatch(/^Dokploy 0\.31\.7 is older than 0\.31\.8/);
		expect(dokployVersionProblem('v0.30.12')).toMatch(/^Dokploy 0\.30\.12 is older/);
		expect(dokployVersionProblem('v0.9.99')).toMatch(/^Dokploy 0\.9\.99 is older/);
		expect(dokployVersionProblem('canary')).toBe(
			'Dokploy reported the version "canary", which is not a release number',
		);
		expect(dokployVersionProblem('x'.repeat(100))).toBe(
			`Dokploy reported the version "${'x'.repeat(40)}", which is not a release number`,
		);
	});

	it('reads the release number Dokploy reports', () => {
		expect(parseDokployVersion('v0.31.9')).toEqual({ major: 0, minor: 31, patch: 9 });
		for (const text of ['v0.31', '0.31.9.1', 'v01.31.9', ' v0.31.9', '']) {
			expect(parseDokployVersion(text)).toBeNull();
		}
	});
});

describe('DokployClient', () => {
	it('reads the Dokploy version with the API key header', async () => {
		const { fetch, calls } = fakeFetch([Response.json('v0.31.9'), Response.json({ version: 1 })]);
		const client = new DokployClient(new URL('https://dokploy.example.com/panel/'), API_KEY, fetch);
		expect(await client.version()).toBe('v0.31.9');
		expect(calls[0]?.url).toBe('https://dokploy.example.com/panel/api/settings.getDokployVersion');
		expect(calls[0]?.init.method).toBe('GET');
		expect(header(calls[0], 'x-api-key')).toBe(API_KEY);
		await expect(client.version()).rejects.toThrow(
			'Dokploy settings.getDokployVersion did not return a version',
		);
	});

	it('requests a deployment with the API key header and the run marker', async () => {
		const { fetch, calls } = fakeFetch([new Response('{}')]);
		const client = new DokployClient(new URL('https://dokploy.example.com/panel'), API_KEY, fetch);
		await client.deploy('app-1', 'GitHub Actions abc', 'marker');
		expect(calls[0]?.url).toBe('https://dokploy.example.com/panel/api/application.deploy');
		expect(calls[0]?.init.method).toBe('POST');
		expect(header(calls[0], 'x-api-key')).toBe(API_KEY);
		expect(JSON.parse(String(calls[0]?.init.body))).toEqual({
			applicationId: 'app-1',
			title: 'GitHub Actions abc',
			description: 'marker',
		});
	});

	it('lists deployments and rejects malformed answers', async () => {
		const { fetch, calls } = fakeFetch([
			Response.json([{ deploymentId: 'd1', status: 'running', description: 'marker' }]),
			Response.json({ deployments: [] }),
			new Response('Unauthorized', { status: 401 }),
		]);
		const client = new DokployClient(new URL('https://dokploy.example.com'), API_KEY, fetch);
		expect(await client.deployments('app 1')).toEqual([
			{
				deploymentId: 'd1',
				title: null,
				description: 'marker',
				status: 'running',
				errorMessage: null,
				createdAt: null,
			},
		]);
		expect(calls[0]?.url).toBe(
			'https://dokploy.example.com/api/deployment.all?applicationId=app+1',
		);
		await expect(client.deployments('app')).rejects.toThrow('did not return a list');
		const error = await client.deployments('app').catch((caught: unknown) => caught);
		expect(error).toBeInstanceOf(HttpError);
		expect((error as HttpError).message).toBe('Dokploy deployment.all failed with HTTP 401');
		expect((error as HttpError).transient).toBe(false);
	});
});

describe('GitHubClient', () => {
	it('finds the newest deployment whose latest status is success', async () => {
		const { fetch, calls } = fakeFetch([
			Response.json([
				{ id: 3, sha: 'c'.repeat(64) },
				{ id: 2, sha: OLD_SHA },
			]),
			Response.json([{ state: 'failure' }]),
			Response.json([{ state: 'success' }]),
		]);
		const client = new GitHubClient(
			new URL('https://api.github.com'),
			'j-about/www.jonathan-about.com',
			'token',
			fetch,
		);
		expect(await client.lastSuccessfulSha('jonathan-about-web')).toBe(OLD_SHA);
		expect(calls[0]?.url).toBe(
			'https://api.github.com/repos/j-about/www.jonathan-about.com/deployments?environment=jonathan-about-web&per_page=100',
		);
		expect(calls[1]?.url).toBe(
			'https://api.github.com/repos/j-about/www.jonathan-about.com/deployments/3/statuses?per_page=1',
		);
		expect(header(calls[0], 'authorization')).toBe('Bearer token');
		expect(header(calls[0], 'x-github-api-version')).toBe('2026-03-10');
	});

	it('creates deployments that skip commit status checks, and statuses with the run log', async () => {
		const { fetch, calls } = fakeFetch([
			Response.json({ id: 7 }, { status: 201 }),
			new Response('{}'),
		]);
		const client = new GitHubClient(new URL('https://api.github.com'), 'o/r', 'token', fetch);
		expect(await client.createDeployment(SHA, 'jonathan-about-web', 'Deploy')).toBe(7);
		expect(JSON.parse(String(calls[0]?.init.body))).toMatchObject({
			ref: SHA,
			environment: 'jonathan-about-web',
			auto_merge: false,
			required_contexts: [],
		});
		await client.setStatus(7, {
			state: 'success',
			description: 'x'.repeat(200),
			logUrl: 'https://github.com/o/r/actions/runs/1',
			environmentUrl: 'https://www.jonathan-about.com',
		});
		expect(calls[1]?.url).toBe('https://api.github.com/repos/o/r/deployments/7/statuses');
		expect(JSON.parse(String(calls[1]?.init.body))).toEqual({
			state: 'success',
			description: 'x'.repeat(140),
			log_url: 'https://github.com/o/r/actions/runs/1',
			environment_url: 'https://www.jonathan-about.com',
		});
	});
});

describe('GitCli', () => {
	let repository: string;
	const commits: string[] = [];

	function git(...args: string[]): string {
		const result = spawnSync('git', args, {
			cwd: repository,
			encoding: 'utf8',
			env: {
				...process.env,
				GIT_AUTHOR_NAME: 'Test',
				GIT_AUTHOR_EMAIL: 'test@example.com',
				GIT_COMMITTER_NAME: 'Test',
				GIT_COMMITTER_EMAIL: 'test@example.com',
			},
		});
		if (result.status !== 0) {
			throw new Error(result.stderr);
		}
		return result.stdout.trim();
	}

	beforeAll(async () => {
		repository = await mkdtemp(join(tmpdir(), 'deploy-git-'));
		git('init', '--quiet', '--object-format=sha256');
		for (const [file, content] of [
			['apps-web.txt', 'one'],
			['docs.txt', 'two'],
		] as const) {
			await writeFile(join(repository, file), content);
			git('add', file);
			git('commit', '--quiet', '--no-verify', '-m', file);
			commits.push(git('rev-parse', 'HEAD'));
		}
	});

	afterAll(async () => {
		await rm(repository, { recursive: true, force: true });
	});

	it('answers history questions on full SHA-256 hashes', () => {
		const [first, second] = commits as [string, string];
		const cli = new GitCli(repository);
		expect(cli.hasCommit(first)).toBe(true);
		expect(cli.hasCommit('f'.repeat(64))).toBe(false);
		expect(cli.isAncestor(first, second)).toBe(true);
		expect(cli.isAncestor(second, first)).toBe(false);
		expect(cli.changed(first, second, ['docs.txt'])).toBe(true);
		expect(cli.changed(first, second, ['apps-web.txt'])).toBe(false);
		expect(() => cli.hasCommit('HEAD')).toThrow('Not a full commit hash');
	});
});

describe('deploy CLI', () => {
	it('skips with a notice and status 0 while Dokploy is not configured', () => {
		const environment = Object.fromEntries(
			Object.entries(process.env).filter(([name]) => !name.startsWith('DOKPLOY_')),
		);
		const result = spawnSync(
			process.execPath,
			[join(import.meta.dirname, '../src/deploy/cli.ts')],
			{
				encoding: 'utf8',
				env: { ...environment, ...GITHUB_ENV, DOKPLOY_URL: 'https://dokploy.example.com' },
			},
		);
		expect(result.status).toBe(0);
		expect(result.stdout).toBe(
			'::notice title=Deployment skipped::Dokploy is not configured; missing repository settings: DOKPLOY_API_KEY, DOKPLOY_DIRECTUS_APPLICATION_ID, DOKPLOY_WEB_APPLICATION_ID.\n',
		);
	});
});
