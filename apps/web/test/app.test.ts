import { request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { RequestHandler } from 'express';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { NON_DOCUMENT_POLICY } from '../app/server/csp.server.ts';
import { clientErrorStatus, createWebApp } from '../server/app.ts';
import {
	DIRECTUS_TOKEN,
	PREVIEW_TOKEN,
	READER,
	REVALIDATE_TOKEN,
	type RecordedLog,
	testServices,
} from './fixtures.ts';

const logs: RecordedLog[] = [];

/** Fails `/client-error` with a 400 error and `/server-error` with a plain error. */
const failingFiles: RequestHandler = (request, _response, next) => {
	if (request.path === '/client-error') {
		next(Object.assign(new URIError("Failed to decode param '%E0%A4%A'"), { status: 400 }));
	} else if (request.path === '/server-error') {
		next(new Error('boom'));
	} else {
		next();
	}
};

let base = '';
let close: () => void = () => {};

beforeAll(async () => {
	const app = createWebApp({
		services: testServices({ reader: () => READER, logs }),
		client: {
			kind: 'build',
			files: failingFiles,
			scripts: { bootstrapModules: ['/assets/entry.js'], modulePreloads: [], introModules: [] },
		},
	});
	const server = app.listen(0);
	await new Promise<void>((resolve) => server.once('listening', resolve));
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	close = () => server.close();
});

afterAll(() => {
	close();
});

/** Sends `GET path` with the path exactly as given (no dot segment resolved); resolves to the status. */
function getRawPath(path: string): Promise<number> {
	const { hostname, port } = new URL(base);
	return new Promise((resolve, reject) => {
		const request = httpRequest({ hostname, port, path, method: 'GET' }, (response) => {
			response.resume();
			response.once('end', () => {
				resolve(response.statusCode ?? 0);
			});
		});
		request.once('error', reject);
		request.end();
	});
}

function errorLogs(): RecordedLog[] {
	return logs.filter((entry) => entry.level === 'error');
}

describe('clientErrorStatus', () => {
	it('reads a 4xx status or statusCode and nothing else', () => {
		expect(clientErrorStatus(Object.assign(new Error('x'), { status: 400 }))).toBe(400);
		expect(clientErrorStatus({ statusCode: 413 })).toBe(413);
		expect(clientErrorStatus({ status: 500 })).toBeNull();
		expect(clientErrorStatus({ status: '400' })).toBeNull();
		expect(clientErrorStatus(new Error('x'))).toBeNull();
		expect(clientErrorStatus(null)).toBeNull();
	});
});

describe('the web application', () => {
	it('answers a client error with its status, without an error log', async () => {
		logs.length = 0;
		const response = await fetch(`${base}/client-error`);
		expect(response.status).toBe(400);
		expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(response.headers.get('content-security-policy')).toBe(NON_DOCUMENT_POLICY);
		expect(await response.text()).toBe('Bad Request\n');
		expect(errorLogs()).toEqual([]);
		expect(logs).toContainEqual(
			expect.objectContaining({
				level: 'info',
				message: 'Request',
				fields: expect.objectContaining({ path: '/client-error', status: 400 }),
			}),
		);
	});

	it('answers any other error with 500 and logs it', async () => {
		logs.length = 0;
		const response = await fetch(`${base}/server-error`);
		expect(response.status).toBe(500);
		expect(await response.text()).toBe('Internal Server Error\n');
		expect(errorLogs()).toContainEqual(
			expect.objectContaining({
				message: 'Unhandled request error',
				fields: expect.objectContaining({ path: '/server-error' }),
			}),
		);
	});

	it('never logs the preview token, in any form of the path the preview route accepts', async () => {
		const encodedToken = [...PREVIEW_TOKEN]
			.map((character) => `%${character.charCodeAt(0).toString(16)}`)
			.join('');
		const paths = [
			`/api/preview/${PREVIEW_TOKEN}/skills`,
			`/API/preview/${PREVIEW_TOKEN}/skills`,
			`/api/Preview/${PREVIEW_TOKEN}/skills`,
			`/./api/preview/${PREVIEW_TOKEN}/x`,
			`/%2e/api/preview/${PREVIEW_TOKEN}/x`,
			`/api/x/../preview/${PREVIEW_TOKEN}/x`,
			`/api/%70review/${PREVIEW_TOKEN}/skills`,
			`/api/preview/${encodedToken}/skills`,
			`/api/preview/${PREVIEW_TOKEN}`,
			`/api/preview/${PREVIEW_TOKEN}/api/preview/${PREVIEW_TOKEN}/skills`,
			`/api/preview/${PREVIEW_TOKEN}/API/Preview/${PREVIEW_TOKEN}/x`,
			`/api/preview/${PREVIEW_TOKEN}/./api/preview/${encodedToken}/x`,
			`/${PREVIEW_TOKEN}/../api/preview/${PREVIEW_TOKEN}/skills`,
			`/api/${PREVIEW_TOKEN}/../preview/${PREVIEW_TOKEN}/skills`,
			`/api/preview/${PREVIEW_TOKEN}/${PREVIEW_TOKEN}`,
			`/api/preview/${PREVIEW_TOKEN}/x/${encodedToken}`,
		];
		for (const path of paths) {
			logs.length = 0;
			expect(await getRawPath(path), path).toBe(302);
			const written = JSON.stringify(logs);
			expect(written, path).not.toContain(PREVIEW_TOKEN);
			expect(written, path).not.toContain(encodedToken);
			expect(logs, path).toContainEqual(
				expect.objectContaining({
					message: 'Request',
					fields: expect.objectContaining({ path: expect.stringMatching(/\/\[token\]$/) }),
				}),
			);
			expect(logs, path).toContainEqual(
				expect.objectContaining({ message: 'Preview mode started' }),
			);
		}
	});

	it('logs the target of the preview entry point without its query', async () => {
		logs.length = 0;
		expect(await getRawPath(`/api/preview/${PREVIEW_TOKEN}/projects/suretbon?x=1`)).toBe(302);
		expect(logs).toContainEqual(
			expect.objectContaining({
				message: 'Preview mode started',
				fields: { path: '/projects/suretbon' },
			}),
		);
	});

	it('logs each request without its query string, and the health checks at debug level', async () => {
		logs.length = 0;
		await fetch(`${base}/client-error?from=someone%40example.com`);
		await fetch(`${base}/healthz`);
		await fetch(`${base}/readyz?probe=1`);
		const requests = logs.filter((entry) => entry.message === 'Request');
		expect(requests).toEqual([
			{
				level: 'info',
				message: 'Request',
				fields: expect.objectContaining({ method: 'GET', path: '/client-error', status: 400 }),
			},
			{
				level: 'debug',
				message: 'Request',
				fields: expect.objectContaining({ method: 'GET', path: '/healthz', status: 200 }),
			},
			{
				level: 'debug',
				message: 'Request',
				fields: expect.objectContaining({ method: 'GET', path: '/readyz' }),
			},
		]);
		expect(JSON.stringify(logs)).not.toMatch(/someone|probe=/);
	});

	it('answers 404 to resource paths that cannot be decoded, without an error', async () => {
		logs.length = 0;
		for (const path of ['/media/%E0%A4%A/x', '/api/preview/%E0%A4%A/x']) {
			const response = await fetch(`${base}${path}`, { redirect: 'manual' });
			expect(response.status).toBe(404);
			expect(await response.text()).toBe('Not Found\n');
		}
		expect(errorLogs()).toEqual([]);
	});

	describe('with requests that carry a secret or a path that does not decode', () => {
		afterEach(() => {
			vi.restoreAllMocks();
		});

		it('logs one request record each, without any secret, and warns nothing on the console', async () => {
			const written: string[] = [];
			for (const method of ['debug', 'info', 'log', 'warn', 'error'] as const) {
				vi.spyOn(console, method).mockImplementation((...data: unknown[]) => {
					written.push(`${method}: ${data.map(String).join(' ')}`);
				});
			}
			const answers: ReadonlyArray<readonly [string, number]> = [
				[`/_data/api/preview/${PREVIEW_TOKEN}/x`, 404],
				[`/api/preview/${PREVIEW_TOKEN}/../../x`, 404],
				[`/api/preview/${PREVIEW_TOKEN}/%2e%2e/%2e%2e//evil`, 404],
				[`/api/preview/${PREVIEW_TOKEN}/%`, 404],
				[`/api/preview/${PREVIEW_TOKEN}%`, 404],
				['/%', 404],
				['/skills%zz', 404],
				['/_data/%E0%A4%A', 404],
				['/media/%/x', 404],
				[`/${PREVIEW_TOKEN}`, 404],
				[`/api/previews/${PREVIEW_TOKEN}`, 404],
				[`/_data/x/${PREVIEW_TOKEN.toUpperCase()}`, 404],
				[`/${REVALIDATE_TOKEN}/../skills`, 200],
				[`/projects/${DIRECTUS_TOKEN}`, 404],
			];
			for (const [path, status] of answers) {
				logs.length = 0;
				expect(await getRawPath(path), path).toBe(status);
				for (const secret of [PREVIEW_TOKEN, REVALIDATE_TOKEN, DIRECTUS_TOKEN]) {
					expect(JSON.stringify(logs).toLowerCase(), path).not.toContain(secret);
				}
				expect(
					logs.filter((entry) => entry.message === 'Request'),
					path,
				).toEqual([
					{
						level: 'info',
						message: 'Request',
						fields: expect.objectContaining({ method: 'GET', status }),
					},
				]);
			}
			expect(written.filter((line) => line.startsWith('warn:'))).toEqual([]);
			expect(written.filter((line) => /URL path|could not be decoded/u.test(line))).toEqual([]);
			expect(written.filter((line) => line.includes(PREVIEW_TOKEN))).toEqual([]);
		});
	});
});
