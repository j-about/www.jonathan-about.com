/**
 * The Compose stack the browser tests run against.
 *
 * The tests read the stack's environment file, by default the git-ignored
 * `.env` at the repository root that `compose.yaml` reads, or the file named by
 * `E2E_ENV_FILE`. `E2E_COMPOSE_PROJECT` names the Compose project when it is
 * not the default one, and `E2E_COMPOSE_FILE` lists the Compose files when
 * they are not `compose.yaml` alone (separated like Compose's own
 * `COMPOSE_FILE`, by `:` on Linux and macOS). The website and Directus are
 * reached on the host ports of that file (`WEB_PORT`, `DIRECTUS_PORT`).
 */

import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { delimiter } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const REPOSITORY_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));

const COMPOSE_FILE = `${REPOSITORY_ROOT}compose.yaml`;

function composeFiles(): readonly string[] {
	const files = process.env.E2E_COMPOSE_FILE;
	if (files === undefined || files === '') {
		return [COMPOSE_FILE];
	}
	return files.split(delimiter).filter((file) => file !== '');
}

export const WEB_SERVICE = 'jonathan-about-web';
export const DIRECTUS_SERVICE = 'jonathan-about-directus';

export interface StackEnvironment {
	readonly webUrl: string;
	readonly directusUrl: string;
	readonly adminEmail: string;
	readonly adminPassword: string;
	readonly previewToken: string;
	readonly revalidateToken: string;
}

function environmentFile(): string {
	return process.env.E2E_ENV_FILE ?? `${REPOSITORY_ROOT}.env`;
}

/** Variables of a dotenv file: `KEY=value` lines, comments and blank lines ignored. */
export function parseEnvironmentFile(text: string): ReadonlyMap<string, string> {
	const values = new Map<string, string>();
	for (const line of text.split(/\r?\n/)) {
		const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
		if (match === null) {
			continue;
		}
		const [, key = '', raw = ''] = match;
		const quoted = /^(['"])(.*)\1$/.exec(raw);
		values.set(key, quoted?.[2] ?? raw);
	}
	return values;
}

let cached: StackEnvironment | null = null;

/** Reads the stack's environment file once; throws when a variable is missing. */
export function stackEnvironment(): StackEnvironment {
	if (cached !== null) {
		return cached;
	}
	const file = environmentFile();
	const values = parseEnvironmentFile(readFileSync(file, 'utf8'));
	const required = (name: string): string => {
		const value = values.get(name);
		if (value === undefined || value === '') {
			throw new Error(`${name} is missing from the stack environment file ${file}`);
		}
		return value;
	};
	cached = {
		webUrl: `http://localhost:${values.get('WEB_PORT') ?? '3000'}`,
		directusUrl: `http://localhost:${values.get('DIRECTUS_PORT') ?? '8055'}`,
		adminEmail: required('ADMIN_EMAIL'),
		adminPassword: required('ADMIN_PASSWORD'),
		previewToken: required('PREVIEW_TOKEN'),
		revalidateToken: required('REVALIDATE_TOKEN'),
	};
	return cached;
}

/** Runs `docker compose` on the stack; resolves with its standard output. */
export async function compose(...args: string[]): Promise<string> {
	const project = process.env.E2E_COMPOSE_PROJECT;
	const { stdout } = await execFileAsync(
		'docker',
		[
			'compose',
			...composeFiles().flatMap((file) => ['--file', file]),
			'--env-file',
			environmentFile(),
			...(project === undefined ? [] : ['--project-name', project]),
			...args,
		],
		{ cwd: REPOSITORY_ROOT },
	);
	return stdout;
}

export interface ContainerLogs {
	readonly stdout: string;
	readonly stderr: string;
}

/** What the container of a service wrote on its standard output and on its standard error. */
export async function containerLogs(service: string): Promise<ContainerLogs> {
	const container = (await compose('ps', '--all', '--quiet', service)).trim();
	if (container === '' || container.includes('\n')) {
		throw new Error(`The stack has no single container for ${service}`);
	}
	const { stdout, stderr } = await execFileAsync('docker', ['logs', container], {
		maxBuffer: 64 * 1024 * 1024,
	});
	return { stdout, stderr };
}

/** Polls `url` until it answers `status`, or fails after `timeoutMs`. */
export async function waitForStatus(url: string, status: number, timeoutMs: number): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	let last = 'no response';
	while (Date.now() < deadline) {
		try {
			const response = await fetch(url, { signal: AbortSignal.timeout(5_000) });
			await response.body?.cancel();
			if (response.status === status) {
				return;
			}
			last = String(response.status);
		} catch (error) {
			last = error instanceof Error ? error.message : String(error);
		}
		await new Promise((resolve) => setTimeout(resolve, 1_000));
	}
	throw new Error(`${url} did not answer ${status} within ${timeoutMs} ms (last: ${last})`);
}

/** Stops Directus; the website keeps running. */
export async function stopDirectus(): Promise<void> {
	await compose('stop', DIRECTUS_SERVICE);
}

/** Starts the stopped Directus container and waits until its health check passes. */
export async function startDirectus(): Promise<void> {
	await compose('up', '--detach', '--wait', '--no-recreate', '--no-deps', DIRECTUS_SERVICE);
}

/** Restarts the website container, which empties its content cache. */
export async function restartWebsite(): Promise<void> {
	await compose('restart', WEB_SERVICE);
	await waitForStatus(`${stackEnvironment().webUrl}/healthz`, 200, 60_000);
}
