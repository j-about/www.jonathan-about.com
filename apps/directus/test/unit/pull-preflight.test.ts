import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
	type FetchFunction,
	localProfileUrl,
	localStackProblem,
	portOf,
	stackDirectusPort,
} from '../../src/tools/pull-preflight.ts';

const syncRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'sync');
const profileUrl = new URL('http://127.0.0.1:8055');
const environmentPath = '/repo/.env';

function answering(status: number): { fetch: FetchFunction; requests: string[] } {
	const requests: string[] = [];
	return {
		requests,
		fetch: async (input) => {
			requests.push(input.href);
			return new Response(status === 200 ? 'pong' : null, { status });
		},
	};
}

const unreachable: FetchFunction = async () => {
	throw new TypeError('fetch failed');
};

describe('localProfileUrl', () => {
	it('reads the local profile of the committed configuration', async () => {
		const config: unknown = JSON.parse(
			await readFile(join(syncRoot, 'directus.config.json'), 'utf8'),
		);
		expect(localProfileUrl(config)?.href).toBe('http://127.0.0.1:8055/');
	});

	it('answers null without a local profile URL', () => {
		expect(localProfileUrl({ profiles: {} })).toBeNull();
		expect(localProfileUrl({ profiles: { local: { url: 'not a URL' } } })).toBeNull();
		expect(localProfileUrl(null)).toBeNull();
	});
});

describe('stackDirectusPort', () => {
	it('reads the last DIRECTUS_PORT line', () => {
		expect(stackDirectusPort('SECRET=x\nDIRECTUS_PORT=18722\nDIRECTUS_PORT="18723"\n')).toBe(
			'18723',
		);
	});

	it('falls back to the Compose default when the variable is absent or empty', () => {
		expect(stackDirectusPort('WEB_PORT=3000\n')).toBe('8055');
		expect(stackDirectusPort('DIRECTUS_PORT=\n')).toBe('8055');
	});
});

describe('portOf', () => {
	it('gives the scheme default when the URL has no port', () => {
		expect(portOf(new URL('http://127.0.0.1'))).toBe('80');
		expect(portOf(new URL('https://example.com'))).toBe('443');
		expect(portOf(profileUrl)).toBe('8055');
	});
});

describe('localStackProblem', () => {
	it('accepts a stack on the profile port whose Directus answers the ping', async () => {
		const { fetch, requests } = answering(200);
		const stack = { environmentPath, environmentFile: 'DIRECTUS_PORT=8055\n' };
		expect(await localStackProblem(profileUrl, stack, fetch)).toBeNull();
		expect(requests).toEqual(['http://127.0.0.1:8055/server/ping']);
	});

	it('refuses a stack published on another port before any request', async () => {
		const { fetch, requests } = answering(200);
		const stack = { environmentPath, environmentFile: 'DIRECTUS_PORT=18722\n' };
		const problem = await localStackProblem(profileUrl, stack, fetch);
		expect(problem).toContain('publishes Directus on port 18722');
		expect(problem).toContain('Set DIRECTUS_PORT=8055 in /repo/.env');
		expect(requests).toEqual([]);
	});

	it('refuses when nothing answers at the profile URL', async () => {
		const stack = { environmentPath, environmentFile: null };
		const problem = await localStackProblem(profileUrl, stack, unreachable);
		expect(problem).toContain('No Directus answers at http://127.0.0.1:8055/server/ping');
		expect(problem).toContain('scripts/stack.sh up');
		expect(await localStackProblem(profileUrl, stack, answering(503).fetch)).toContain(
			'No Directus answers',
		);
	});
});
