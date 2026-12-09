import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { type IncomingHttpHeaders, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import compression from 'compression';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NON_DOCUMENT_POLICY } from '../app/server/csp.server.ts';
import { clientFiles, indexPrecompressed, preferredEncoding } from '../app/server/static.server.ts';
import { precompressDirectory } from '../vite-plugins/precompress.ts';

describe('preferredEncoding', () => {
	it('prefers Brotli, then gzip, among the variants a request accepts', () => {
		expect(preferredEncoding('gzip, deflate, br, zstd', ['br', 'gzip'])).toBe('br');
		expect(preferredEncoding('gzip;q=1.0, br;q=0.5', ['br', 'gzip'])).toBe('br');
		expect(preferredEncoding('gzip', ['br', 'gzip'])).toBe('gzip');
		expect(preferredEncoding('br', ['gzip'])).toBeNull();
	});

	it('refuses codings with q=0 and reads the wildcard', () => {
		expect(preferredEncoding('br;q=0, gzip', ['br', 'gzip'])).toBe('gzip');
		expect(preferredEncoding('*', ['br', 'gzip'])).toBe('br');
		expect(preferredEncoding('*;q=0', ['br', 'gzip'])).toBeNull();
		expect(preferredEncoding('identity', ['br', 'gzip'])).toBeNull();
		expect(preferredEncoding('', ['br', 'gzip'])).toBeNull();
		expect(preferredEncoding(undefined, ['br', 'gzip'])).toBeNull();
	});
});

describe('client files', () => {
	const SCRIPT = `export const answer = ${JSON.stringify('x'.repeat(4000))};\n`;
	let directory = '';
	let base = '';
	let close: () => void = () => {};

	beforeAll(async () => {
		directory = await mkdtemp(join(tmpdir(), 'client-files-'));
		await mkdir(join(directory, 'assets'));
		await mkdir(join(directory, '.vite'));
		await writeFile(join(directory, 'assets', 'entry-abc123.js'), SCRIPT);
		await writeFile(join(directory, 'assets', 'font-abc123.woff2'), 'woff2'.repeat(400));
		await writeFile(join(directory, 'favicon.svg'), `<svg>${' '.repeat(2000)}</svg>`);
		await writeFile(
			join(directory, '.vite', 'manifest.json'),
			JSON.stringify({ a: 'b'.repeat(900) }),
		);
		await precompressDirectory(directory);

		const app = express();
		app.use(compression());
		app.use(await clientFiles(directory));
		app.use((_request, response) => {
			response.status(404).end();
		});
		const server = app.listen(0);
		await new Promise<void>((resolve) => server.once('listening', resolve));
		base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
		close = () => server.close();
	});

	afterAll(async () => {
		close();
		await rm(directory, { recursive: true, force: true });
	});

	interface RawResponse {
		readonly status: number;
		readonly headers: IncomingHttpHeaders;
		readonly body: Buffer;
	}

	/** The response as sent, without decoding its body. */
	function get(path: string, acceptEncoding: string, method = 'GET'): Promise<RawResponse> {
		return new Promise((resolve, reject) => {
			const outgoing = request(
				`${base}${path}`,
				{ method, headers: { 'Accept-Encoding': acceptEncoding } },
				(incoming) => {
					const chunks: Buffer[] = [];
					incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
					incoming.on('end', () => {
						resolve({
							status: incoming.statusCode ?? 0,
							headers: incoming.headers,
							body: Buffer.concat(chunks),
						});
					});
				},
			);
			outgoing.on('error', reject);
			outgoing.end();
		});
	}

	it('writes variants of text files only, outside dot directories', async () => {
		const index = await indexPrecompressed(directory);
		expect([...index.keys()].sort()).toEqual(['/assets/entry-abc123.js', '/favicon.svg']);
		expect(index.get('/assets/entry-abc123.js')).toEqual({
			br: 'assets/entry-abc123.js.br',
			gzip: 'assets/entry-abc123.js.gz',
		});
	});

	it('sends the Brotli variant as is, with the type and caching of the file', async () => {
		const response = await get('/assets/entry-abc123.js', 'gzip, deflate, br');
		expect(response.status).toBe(200);
		expect(response.headers['content-encoding']).toBe('br');
		expect(response.headers['content-type']).toBe('text/javascript; charset=utf-8');
		expect(response.headers.vary).toBe('Accept-Encoding');
		expect(response.headers['cache-control']).toBe('public, max-age=31536000, immutable');
		expect(response.headers['content-security-policy']).toBe(NON_DOCUMENT_POLICY);
		expect(response.body).toEqual(await readFile(join(directory, 'assets', 'entry-abc123.js.br')));
	});

	it('sends the gzip variant to clients without Brotli', async () => {
		const response = await get('/assets/entry-abc123.js', 'gzip;q=1, br;q=0');
		expect(response.headers['content-encoding']).toBe('gzip');
		expect(response.body).toEqual(await readFile(join(directory, 'assets', 'entry-abc123.js.gz')));
	});

	it('sends the file itself to clients that accept neither', async () => {
		const response = await get('/assets/entry-abc123.js', 'identity');
		expect(response.headers['content-encoding']).toBeUndefined();
		expect(response.headers.vary).toBe('Accept-Encoding');
		expect(response.body.toString()).toBe(SCRIPT);
	});

	it('answers HEAD with the headers of the variant', async () => {
		const response = await get('/favicon.svg', 'br', 'HEAD');
		expect(response.headers['content-encoding']).toBe('br');
		expect(response.headers['content-type']).toBe('image/svg+xml');
		expect(response.headers['cache-control']).toBe('public, max-age=3600');
		expect(response.body.length).toBe(0);
	});

	it('never serves the variant files themselves', async () => {
		for (const path of [
			'/assets/entry-abc123.js.br',
			'/assets/entry-abc123.js.gz',
			'/assets/entry-abc123.js%2Ebr',
			'/favicon.svg.gz',
		]) {
			const response = await get(path, 'gzip, deflate, br');
			expect(response.status).toBe(404);
			expect(response.headers['content-encoding']).toBeUndefined();
		}
	});

	it('leaves fonts uncompressed and never serves dot directories', async () => {
		const font = await get('/assets/font-abc123.woff2', 'br');
		expect(font.headers['content-encoding']).toBeUndefined();
		expect(font.headers['content-type']).toBe('font/woff2');
		expect((await get('/.vite/manifest.json', 'br')).status).toBe(404);
	});
});
