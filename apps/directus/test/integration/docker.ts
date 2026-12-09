/**
 * Drives Docker for the integration tests: a private network per suite, a
 * PostgreSQL container with the image of the local stack, a stand-in for the
 * website's cache invalidation endpoint, and Directus containers of the image
 * under test.
 */

import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

/** Directus image under test, built from `apps/directus/Dockerfile`. */
export const DIRECTUS_IMAGE = process.env.DIRECTUS_IMAGE ?? 'jonathan-about-directus:local';

export async function docker(...args: string[]): Promise<string> {
	const { stdout } = await run('docker', args, { maxBuffer: 64 * 1024 * 1024 });
	return stdout.trim();
}

/** PostgreSQL image of the local stack, read from `compose.yaml` so that both stay identical. */
async function postgresImage(): Promise<string> {
	const compose = await readFile(join(repositoryRoot, 'compose.yaml'), 'utf8');
	const match = /^\s+image:\s+(postgres:\S+)$/m.exec(compose);
	if (match?.[1] === undefined) {
		throw new Error('compose.yaml names no PostgreSQL image');
	}
	return match[1];
}

/** Host name of the website on the network of the stack, as in `compose.yaml`. */
const WEBSITE_HOST = 'jonathan-about-web';

/**
 * Program of the stand-in website, run by the Node.js of the image under
 * test: on port 3000, it answers every request at once with 204 No Content
 * and writes it on its standard output as one JSON line.
 */
const WEBSITE_PROGRAM = `
const http = process.getBuiltinModule('node:http');
http.createServer((request, response) => {
	const chunks = [];
	request.on('data', (chunk) => chunks.push(chunk));
	request.on('end', () => {
		process.stdout.write(JSON.stringify({
			method: request.method,
			path: request.url,
			authorization: request.headers.authorization ?? null,
			body: Buffer.concat(chunks).toString('utf8'),
		}) + '\\n');
		response.writeHead(204).end();
	});
}).listen(3000);
`;

/**
 * Health check of the stand-in website: a TCP connection to its port, which
 * sends it no HTTP request and so leaves no line on its output.
 */
const WEBSITE_HEALTH_COMMAND = `node --eval "process.getBuiltinModule('node:net').connect(3000, '127.0.0.1').on('connect', () => process.exit(0)).on('error', () => process.exit(1))"`;

/** A request the stand-in website received. */
export interface WebsiteRequest {
	readonly method: string;
	readonly path: string;
	readonly authorization: string | null;
	readonly body: string;
}

export function hexSecret(): string {
	return randomBytes(32).toString('hex');
}

export interface Secrets {
	readonly dbPassword: string;
	readonly secret: string;
	readonly adminPassword: string;
	readonly siteReaderToken: string;
	readonly previewToken: string;
	readonly revalidateToken: string;
}

export function createSecrets(): Secrets {
	return {
		dbPassword: hexSecret(),
		secret: hexSecret(),
		adminPassword: hexSecret(),
		siteReaderToken: hexSecret(),
		previewToken: hexSecret(),
		revalidateToken: hexSecret(),
	};
}

export type HealthState = 'healthy' | 'exited';

export interface StartOptions {
	readonly name: string;
	readonly withAdminPassword: boolean;
	readonly environment?: Readonly<Record<string, string>>;
	/** Host directory mounted, read-only, in place of the image's sync files. */
	readonly syncDirectory?: string;
}

/** A network and a database, shared by the Directus containers of one suite. */
export class Stack {
	readonly prefix = `ja-it-${randomBytes(4).toString('hex')}`;
	readonly network = `${this.prefix}-net`;
	readonly database = `${this.prefix}-db`;
	readonly website = `${this.prefix}-web`;
	readonly secrets = createSecrets();
	readonly #containers: string[] = [];

	async start(): Promise<void> {
		await docker('network', 'create', this.network);
		await docker(
			'run',
			'--detach',
			'--name',
			this.database,
			'--network',
			this.network,
			'--env',
			'POSTGRES_DB=directus',
			'--env',
			'POSTGRES_USER=directus',
			'--env',
			`POSTGRES_PASSWORD=${this.secrets.dbPassword}`,
			'--health-cmd',
			'pg_isready --username directus --dbname directus',
			'--health-interval',
			'1s',
			'--health-retries',
			'60',
			await postgresImage(),
		);
		await docker(
			'run',
			'--detach',
			'--name',
			this.website,
			'--network',
			this.network,
			'--network-alias',
			WEBSITE_HOST,
			'--health-cmd',
			WEBSITE_HEALTH_COMMAND,
			'--health-interval',
			'1s',
			'--health-retries',
			'60',
			'--entrypoint',
			'node',
			DIRECTUS_IMAGE,
			'--eval',
			WEBSITE_PROGRAM,
		);
		await this.waitForHealth(this.database, 60_000);
		await this.waitForHealth(this.website, 60_000);
	}

	/** Requests the stand-in website has received, oldest first. */
	async websiteRequests(): Promise<WebsiteRequest[]> {
		const { stdout } = await this.logStreams(this.website);
		return stdout
			.split('\n')
			.filter((line) => line !== '')
			.map((line) => JSON.parse(line) as WebsiteRequest);
	}

	environment(options: StartOptions): string[] {
		const values: Record<string, string> = {
			SECRET: this.secrets.secret,
			PUBLIC_URL: 'http://localhost:8055',
			DB_CLIENT: 'pg',
			DB_HOST: this.database,
			DB_PORT: '5432',
			DB_DATABASE: 'directus',
			DB_USER: 'directus',
			DB_PASSWORD: this.secrets.dbPassword,
			ADMIN_EMAIL: 'admin@example.com',
			IP_TRUST_PROXY: 'false',
			STORAGE_LOCATIONS: 'local',
			STORAGE_LOCAL_ROOT: '/directus/uploads',
			CONTENT_SECURITY_POLICY_DIRECTIVES__FRAME_SRC: 'http://localhost:3000',
			PREVIEW_BASE_URL: 'http://localhost:3000',
			PREVIEW_TOKEN: this.secrets.previewToken,
			SITE_READER_TOKEN: this.secrets.siteReaderToken,
			REVALIDATE_URL: `http://${WEBSITE_HOST}:3000/api/revalidate`,
			REVALIDATE_TOKEN: this.secrets.revalidateToken,
			FLOWS_ENV_ALLOW_LIST: 'REVALIDATE_URL,REVALIDATE_TOKEN',
			TELEMETRY: 'false',
			...options.environment,
		};
		if (options.withAdminPassword) {
			values.ADMIN_PASSWORD = this.secrets.adminPassword;
		}
		return Object.entries(values).flatMap(([key, value]) => ['--env', `${key}=${value}`]);
	}

	/** Starts a Directus container and returns its name. */
	async startDirectus(options: StartOptions): Promise<string> {
		const name = `${this.prefix}-${options.name}`;
		const mounts =
			options.syncDirectory === undefined
				? []
				: ['--volume', `${options.syncDirectory}:/directus/jonathan-about/sync:ro`];
		this.#containers.push(name);
		await docker(
			'run',
			'--detach',
			'--name',
			name,
			'--network',
			this.network,
			'--publish',
			'127.0.0.1::8055',
			'--health-interval',
			'2s',
			...mounts,
			...this.environment(options),
			DIRECTUS_IMAGE,
		);
		return name;
	}

	/** Waits until the container is healthy, or has exited. */
	async waitForHealth(container: string, timeoutMs: number): Promise<HealthState> {
		const deadline = Date.now() + timeoutMs;
		while (Date.now() < deadline) {
			const state = await docker(
				'inspect',
				'--format',
				'{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}',
				container,
			);
			const [status, health] = state.split(' ');
			if (status === 'exited' || status === 'dead') {
				return 'exited';
			}
			if (health === 'healthy') {
				return 'healthy';
			}
			await delay(1000);
		}
		throw new Error(`${container} was neither healthy nor stopped after ${String(timeoutMs)} ms`);
	}

	async exitCode(container: string): Promise<number> {
		return Number(await docker('inspect', '--format', '{{.State.ExitCode}}', container));
	}

	/** What the container wrote on its standard output and on its standard error. */
	async logStreams(container: string): Promise<{ stdout: string; stderr: string }> {
		const { stdout, stderr } = await run('docker', ['logs', container], {
			maxBuffer: 64 * 1024 * 1024,
		});
		return { stdout, stderr };
	}

	async logs(container: string): Promise<string> {
		const { stdout, stderr } = await this.logStreams(container);
		return `${stdout}${stderr}`;
	}

	/** Records of the startup runtime, without the Directus server records. */
	async startupRecords(container: string): Promise<Record<string, unknown>[]> {
		return (await this.logs(container))
			.split('\n')
			.filter((line) => line.startsWith('{'))
			.map((line) => JSON.parse(line) as Record<string, unknown>)
			.filter((record) => record.component === 'startup');
	}

	async baseUrl(container: string): Promise<string> {
		const binding = await docker('port', container, '8055/tcp');
		const address = binding.split('\n')[0] ?? '';
		return `http://${address}`;
	}

	/** Runs SQL in the database and returns the rows as tab-separated lines. */
	async sql(statement: string): Promise<string[]> {
		const output = await docker(
			'exec',
			this.database,
			'psql',
			'--username',
			'directus',
			'--dbname',
			'directus',
			'--tuples-only',
			'--no-align',
			'--field-separator',
			'\t',
			'--command',
			statement,
		);
		return output === '' ? [] : output.split('\n');
	}

	async stop(container: string): Promise<void> {
		await docker('stop', '--time', '20', container);
	}

	async remove(container: string): Promise<void> {
		await docker('rm', '--force', '--volumes', container);
	}

	async dispose(): Promise<void> {
		for (const container of [...this.#containers, this.database, this.website]) {
			await docker('rm', '--force', '--volumes', container).catch(() => undefined);
		}
		await docker('network', 'rm', this.network).catch(() => undefined);
	}
}
