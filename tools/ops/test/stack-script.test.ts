import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const script = join(repoRoot, 'scripts', 'stack.sh');

const SECRETS = [
	'SECRET',
	'DB_PASSWORD',
	'ADMIN_PASSWORD',
	'SITE_READER_TOKEN',
	'REVALIDATE_TOKEN',
	'PREVIEW_TOKEN',
] as const;

let directory: string;
let envFile: string;

function run(...args: string[]): { status: number | null; stdout: string; stderr: string } {
	const result = spawnSync('bash', [script, ...args], {
		encoding: 'utf8',
		env: { ...process.env, STACK_ENV_FILE: envFile },
	});
	return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function parseEnv(text: string): Map<string, string> {
	const entries = new Map<string, string>();
	for (const line of text.split('\n')) {
		const match = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
		if (match?.[1] !== undefined && match[2] !== undefined) {
			entries.set(match[1], match[2]);
		}
	}
	return entries;
}

async function readEnv(): Promise<Map<string, string>> {
	return parseEnv(await readFile(envFile, 'utf8'));
}

beforeEach(async () => {
	directory = await mkdtemp(join(tmpdir(), 'stack-script-'));
	envFile = join(directory, '.env');
});

afterEach(async () => {
	await rm(directory, { recursive: true, force: true });
});

describe('scripts/stack.sh env', () => {
	it('writes every variable, with distinct 64-character hexadecimal secrets, readable by its owner only', async () => {
		const result = run('env');
		expect(result.status).toBe(0);
		const env = await readEnv();
		const secrets = SECRETS.map((name) => env.get(name));
		for (const value of secrets) {
			expect(value).toMatch(/^[0-9a-f]{64}$/);
		}
		expect(new Set(secrets).size).toBe(SECRETS.length);
		expect(env.get('ADMIN_EMAIL')).toBe('admin@example.com');
		expect(env.get('DIRECTUS_PORT')).toBe('8055');
		expect(env.get('WEB_PORT')).toBe('3000');
		expect(env.get('DIRECTUS_ALLOW_DESTRUCTIVE_SCHEMA')).toBe('false');
		expect((await stat(envFile)).mode & 0o777).toBe(0o600);
	});

	it('never changes existing values and adds only the missing ones', async () => {
		await writeFile(envFile, 'SECRET=kept\nWEB_PORT=4000\n', { mode: 0o600 });
		expect(run('env').status).toBe(0);
		const env = await readEnv();
		expect(env.get('SECRET')).toBe('kept');
		expect(env.get('WEB_PORT')).toBe('4000');
		expect(env.get('PREVIEW_TOKEN')).toMatch(/^[0-9a-f]{64}$/);

		const before = await readFile(envFile, 'utf8');
		const again = run('env');
		expect(again.status).toBe(0);
		expect(again.stdout).toBe('');
		expect(await readFile(envFile, 'utf8')).toBe(before);
	});

	it('writes exactly the variables that compose.yaml reads and .env.example lists', async () => {
		expect(run('env').status).toBe(0);
		const written = [...(await readEnv()).keys()].sort();

		const compose = await readFile(join(repoRoot, 'compose.yaml'), 'utf8');
		const interpolated = new Set<string>();
		for (const match of compose.matchAll(/(?<!\$)\$\{([A-Z][A-Z0-9_]*)/g)) {
			if (match[1] !== undefined) {
				interpolated.add(match[1]);
			}
		}
		expect([...interpolated].sort()).toEqual(written);

		const example = parseEnv(await readFile(join(repoRoot, '.env.example'), 'utf8'));
		expect([...example.keys()].sort()).toEqual(written);
		for (const name of SECRETS) {
			expect(example.get(name), name).toBe('');
		}
	});
});

describe('scripts/stack.sh commands', () => {
	it.each(['down', 'reset', 'logs'])('%s refuses to run without an environment file', (command) => {
		const result = run(command);
		expect(result.status).toBe(1);
		expect(result.stderr).toContain('does not exist');
	});

	it('rejects unknown commands', () => {
		const result = run('restart');
		expect(result.status).toBe(1);
		expect(result.stderr).toContain("unknown command 'restart'");
	});
});
