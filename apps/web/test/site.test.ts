import { request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SkillGroupContent } from '../app/lib/content.ts';
import { INTRO_SEEN_COOKIE, INTRO_SEEN_VALUE } from '../app/lib/gate.ts';
import { DOCUMENT_PAYLOAD_ID, parseDocumentPayload } from '../app/lib/route-data.ts';
import { NOINDEX_CONTENT } from '../app/lib/seo.ts';
import type { ContentReader } from '../app/server/content.server.ts';
import { NON_DOCUMENT_POLICY } from '../app/server/csp.server.ts';
import type { DirectusGateway } from '../app/server/directus.server.ts';
import { ContentUnavailableError } from '../app/server/errors.server.ts';
import { IMMUTABLE_CACHE_CONTROL } from '../app/server/media.server.ts';
import type { ServerServices } from '../app/server/scope.server.ts';
import { createSiteRouter, matchResource } from '../app/server/site.server.ts';
import { createPreviewCookieValue, PREVIEW_COOKIE } from '../app/server/tokens.server.ts';
import {
	PREVIEW_TOKEN,
	READER,
	REVALIDATE_TOKEN,
	type RecordedLog,
	SHARE_IMAGE,
	SKILL_GROUPS,
	testServices,
} from './fixtures.ts';

const unavailable = async (): Promise<never> => {
	throw new ContentUnavailableError('site_settings');
};

/** Modules of the intro engine in the scripts of the site router. */
const INTRO_MODULES = ['/assets/intro.js', '/assets/three.js'];

const BROWSER_USER_AGENT =
	'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/150.0 Safari/537.36';

/** The payload of the JSON data block of `html`. */
function documentPayload(html: string) {
	const block = new RegExp(
		`<script type="application/json" id="${DOCUMENT_PAYLOAD_ID}">([^<]*)</script>`,
	).exec(html)?.[1];
	return parseDocumentPayload(block ?? '');
}

/** The document state of the JSON data block of `html`. */
function documentState(html: string) {
	return documentPayload(html)?.document;
}

/** Content of the requests of the current test. */
let reader: ContentReader = READER;
const logs: RecordedLog[] = [];
let invalidations = 0;

const NO_ASSET: DirectusGateway['fetchAsset'] = async () => new Response(null, { status: 404 });

/** Directus answer to the share image requests of the current test. */
let fetchAsset: DirectusGateway['fetchAsset'] = NO_ASSET;

const services: ServerServices = {
	...testServices({
		reader: () => reader,
		logs,
		fetchAsset: (id, preset, timeoutMs) => fetchAsset(id, preset, timeoutMs),
	}),
	content: {
		reader: () => reader,
		invalidate: () => {
			invalidations += 1;
		},
	},
};

let base = '';
let close: () => void = () => {};

beforeAll(async () => {
	const app = express();
	app.use(
		createSiteRouter({
			services,
			scripts: {
				bootstrapModules: ['/assets/entry.js'],
				modulePreloads: ['/assets/chunk.js'],
				introModules: INTRO_MODULES,
			},
		}),
	);
	const server = app.listen(0);
	await new Promise<void>((resolve) => server.once('listening', resolve));
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	close = () => server.close();
});

afterAll(() => {
	close();
});

async function get(path: string, init: RequestInit = {}): Promise<Response> {
	return fetch(`${base}${path}`, init);
}

interface RawResponse {
	readonly status: number;
	readonly contentType: string | undefined;
	readonly setCookie: readonly string[];
	readonly body: string;
}

/** Sends `GET path` with the path exactly as given: no dot segment resolved, nothing encoded. */
function getRawPath(path: string): Promise<RawResponse> {
	return new Promise((resolve, reject) => {
		const outgoing = httpRequest(`${base}${path}`, { path }, (incoming) => {
			let body = '';
			incoming.setEncoding('utf8');
			incoming.on('data', (chunk: string) => {
				body += chunk;
			});
			incoming.once('end', () => {
				resolve({
					status: incoming.statusCode ?? 0,
					contentType: incoming.headers['content-type'],
					setCookie: incoming.headers['set-cookie'] ?? [],
					body,
				});
			});
		});
		outgoing.once('error', reject);
		outgoing.end();
	});
}

function errorLogs(): RecordedLog[] {
	return logs.filter((entry) => entry.level === 'error');
}

function withReader(next: ContentReader, run: () => Promise<void>): () => Promise<void> {
	return async () => {
		reader = next;
		try {
			await run();
		} finally {
			reader = READER;
		}
	};
}

describe('GET /_data/<path>', () => {
	it('answers the layout and the page as JSON, never indexed nor stored by shared caches', async () => {
		const response = await get('/_data/skills');
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
		expect(response.headers.get('cache-control')).toBe('private, no-cache');
		expect(response.headers.get('x-robots-tag')).toBe('noindex');
		expect(response.headers.get('content-security-policy')).toBe(NON_DOCUMENT_POLICY);
		const body = await response.json();
		expect(body.layout).toMatchObject({ siteName: 'Jane Doe' });
		expect(body.page).toMatchObject({
			kind: 'page',
			data: { route: 'skills', command: 'cd skills', groups: SKILL_GROUPS },
		});
	});

	it('ignores the screen of the page', async () => {
		const [plain, paged] = await Promise.all([get('/_data/skills'), get('/_data/skills?page=2')]);
		expect(await paged.json()).toEqual(await plain.json());
	});

	it('answers the home page at the prefix', async () => {
		for (const path of ['/_data', '/_data/']) {
			const body = await (await get(path)).json();
			expect(body.page.data.route).toBe('home');
		}
	});

	it('answers 404 with the suggestions for an unknown path or project', async () => {
		for (const path of ['/_data/skils', '/_data/projects/gamma']) {
			const response = await get(path);
			expect(response.status).toBe(404);
			const body = await response.json();
			expect(body.page.kind).toBe('not-found');
			expect(body.page.suggestions.length).toBeGreaterThan(0);
		}
	});

	it(
		'answers 503 with Retry-After while the content is unavailable',
		withReader({ ...READER, layout: unavailable }, async () => {
			const response = await get('/_data/skills');
			expect(response.status).toBe(503);
			expect(response.headers.get('retry-after')).toBe('30');
			expect(await response.json()).toEqual({ layout: null, page: { kind: 'unavailable' } });
		}),
	);

	it(
		'answers 500 and logs an unexpected error',
		withReader(
			{
				...READER,
				skillGroups: async () => {
					throw new Error('boom');
				},
			},
			async () => {
				logs.length = 0;
				const response = await get('/_data/skills');
				expect(response.status).toBe(500);
				expect((await response.json()).page).toEqual({ kind: 'error' });
				expect(logs).toContainEqual(
					expect.objectContaining({
						level: 'error',
						message: 'Request failed',
						fields: expect.objectContaining({ method: 'GET', path: '/_data/skills' }),
					}),
				);
			},
		),
	);

	it('is never stored and never indexed in preview mode', async () => {
		const cookie = `${PREVIEW_COOKIE}=${createPreviewCookieValue(PREVIEW_TOKEN, Date.now())}`;
		const response = await get('/_data/skills', { headers: { Cookie: cookie } });
		expect(response.status).toBe(200);
		expect(response.headers.get('cache-control')).toBe('private, no-store');
		expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow');
	});

	it('is told from a document by the path with its dot segments resolved', async () => {
		const data = await getRawPath('/x/../_DATA/skills');
		expect(data.status).toBe(200);
		expect(data.contentType).toBe('application/json; charset=utf-8');
		expect(JSON.parse(data.body).page.data.route).toBe('skills');
		const document = await getRawPath('/_data/../skills');
		expect(document.status).toBe(200);
		expect(document.contentType).toBe('text/html; charset=utf-8');
		expect(documentState(document.body)).toMatchObject({ showGate: false });
		expect((await getRawPath('/_database')).contentType).toBe('text/html; charset=utf-8');
	});

	it('answers HEAD without a body and refuses other methods', async () => {
		const head = await get('/_data/nope', { method: 'HEAD' });
		expect(head.status).toBe(404);
		expect(await head.text()).toBe('');
		const post = await get('/_data/skills', { method: 'POST' });
		expect(post.status).toBe(405);
		expect(post.headers.get('allow')).toBe('GET, HEAD');
	});
});

describe('documents', () => {
	it('embed the data of the endpoint and reference the client scripts with the nonce', async () => {
		const response = await get('/projects/alpha?page=2');
		expect(response.status).toBe(200);
		const policy = response.headers.get('content-security-policy') ?? '';
		const nonce = /'nonce-([^']+)'/.exec(policy)?.[1];
		expect(nonce).toBeDefined();
		const html = await response.text();
		expect(html).toContain(`<script type="module" src="/assets/entry.js" nonce="${nonce}"`);
		expect(html).toContain(`<link rel="modulepreload" href="/assets/chunk.js" nonce="${nonce}"/>`);
		expect(html).toContain('<title>Alpha</title>');
		const block = new RegExp(
			`<script type="application/json" id="${DOCUMENT_PAYLOAD_ID}">([^<]*)</script>`,
		).exec(html)?.[1];
		const payload = parseDocumentPayload(block ?? '');
		expect(payload?.document).toEqual({
			showGate: false,
			preview: false,
			visualEditorOrigin: null,
			introModules: [],
		});
		expect(payload?.data).toEqual(await (await get('/_data/projects/alpha')).json());
	});

	it('name the modules of the intro engine when they show the gate, without loading them', async () => {
		const browser = { 'user-agent': BROWSER_USER_AGENT };
		const firstVisit = await (await get('/skills', { headers: browser })).text();
		expect(documentState(firstVisit)).toMatchObject({
			showGate: true,
			introModules: INTRO_MODULES,
		});
		for (const module of INTRO_MODULES) {
			expect(firstVisit).not.toContain(`href="${module}"`);
			expect(firstVisit).not.toContain(`src="${module}"`);
		}
		const seen = await (
			await get('/skills', {
				headers: { ...browser, cookie: `${INTRO_SEEN_COOKIE}=${INTRO_SEEN_VALUE}` },
			})
		).text();
		expect(documentState(seen)).toMatchObject({ showGate: false, introModules: [] });
	});

	it('allow the data: images of the Visual Editor in preview mode only', async () => {
		const imageSources = (response: Response): string[] =>
			/(?:^|;\s*)img-src ([^;]*)/
				.exec(response.headers.get('content-security-policy') ?? '')?.[1]
				?.split(' ') ?? [];
		const cookie = `${PREVIEW_COOKIE}=${createPreviewCookieValue(PREVIEW_TOKEN, Date.now())}`;
		const preview = await get('/skills', { headers: { Cookie: cookie } });
		expect(imageSources(preview)).toContain('data:');
		const visitor = await get('/skills');
		expect(imageSources(visitor)).toContain("'self'");
		expect(imageSources(visitor)).not.toContain('data:');
	});

	it('have the status of their result and no body for HEAD', async () => {
		expect((await get('/nope')).status).toBe(404);
		const head = await get('/nope', { method: 'HEAD' });
		expect(head.status).toBe(404);
		expect(head.headers.get('content-type')).toBe('text/html; charset=utf-8');
		expect(await head.text()).toBe('');
	});

	it(
		'are the 503 page while the content is unavailable',
		withReader({ ...READER, layout: unavailable }, async () => {
			const response = await get('/skills');
			expect(response.status).toBe(503);
			expect(response.headers.get('retry-after')).toBe('30');
			expect(await response.text()).toContain('<title>503: service unavailable</title>');
		}),
	);
});

describe('documents whose page fails to render', () => {
	/** Skill groups of the wrong shape: the loader passes them on, the page cannot render them. */
	const MALFORMED_GROUPS = [
		{ id: 1, category: 'Languages', matrixAlias: '', skills: null },
	] as unknown as readonly SkillGroupContent[];

	const USER_AGENTS = {
		browser: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/150.0 Safari/537.36',
		crawler: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
	};

	for (const [client, userAgent] of Object.entries(USER_AGENTS)) {
		it(
			`are the 500 page with the layout, never indexed (${client})`,
			withReader({ ...READER, skillGroups: async () => MALFORMED_GROUPS }, async () => {
				logs.length = 0;
				const response = await get('/skills', { headers: { 'User-Agent': userAgent } });
				expect(response.status).toBe(500);
				expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
				const html = await response.text();
				expect(html).toContain('<title>500: internal error | Jane Doe</title>');
				expect(html).toContain(`<meta name="robots" content="${NOINDEX_CONTENT}"/>`);
				expect(html).not.toContain('rel="canonical"');
				expect(html).toContain('Something went wrong while rendering this page.');
				expect(html).toContain('<nav');
				const block = new RegExp(
					`<script type="application/json" id="${DOCUMENT_PAYLOAD_ID}">([^<]*)</script>`,
				).exec(html)?.[1];
				expect(parseDocumentPayload(block ?? '')?.data.page).toEqual({ kind: 'error' });
				expect(errorLogs()).toEqual([
					expect.objectContaining({
						message: 'Request failed',
						fields: expect.objectContaining({ method: 'GET', path: '/skills' }),
					}),
				]);
			}),
		);
	}
});

describe('resource endpoints', () => {
	const IMAGE_PATH = `/media/${SHARE_IMAGE.id}/${SHARE_IMAGE.version}`;

	function withAsset(next: DirectusGateway['fetchAsset'], run: () => Promise<void>) {
		return async () => {
			fetchAsset = next;
			logs.length = 0;
			try {
				await run();
			} finally {
				fetchAsset = NO_ASSET;
			}
		};
	}

	it('are matched like the pages: case-insensitive, trailing slash, decoded parameters', () => {
		expect(matchResource('/Media/a%2Db/c/', 'GET')?.params).toMatchObject({
			id: 'a-b',
			version: 'c',
		});
		expect(matchResource('/api/preview/t/projects/alpha', 'HEAD')?.params).toMatchObject({
			token: 't',
			'*': 'projects/alpha',
		});
		expect(matchResource('/robots.txt', 'POST')).toBeNull();
		expect(matchResource('/api/revalidate', 'DELETE')).not.toBeNull();
		expect(matchResource('/media/a', 'GET')).toBeNull();
	});

	it('invalidate the cache on an authorised POST /api/revalidate', async () => {
		const before = invalidations;
		const response = await get('/api/revalidate', {
			method: 'POST',
			headers: { Authorization: `Bearer ${REVALIDATE_TOKEN}`, 'Content-Type': 'application/json' },
			body: JSON.stringify({ event: 'items.update', collection: 'projects' }),
		});
		expect(response.status).toBe(204);
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(response.headers.get('content-security-policy')).toBe(NON_DOCUMENT_POLICY);
		expect(invalidations).toBe(before + 1);
	});

	it('refuse an unauthorised revalidation and any other method', async () => {
		const unauthorised = await get('/api/revalidate', { method: 'POST' });
		expect(unauthorised.status).toBe(401);
		expect(unauthorised.headers.get('www-authenticate')).toBe('Bearer');
		const read = await get('/api/revalidate');
		expect(read.status).toBe(405);
		expect(read.headers.get('allow')).toBe('POST');
	});

	it('start preview mode with one cookie and redirect to the path', async () => {
		logs.length = 0;
		const response = await get(`/API/Preview/${PREVIEW_TOKEN}/projects/alpha?draft=1`, {
			redirect: 'manual',
		});
		expect(response.status).toBe(302);
		expect(response.headers.get('location')).toBe('/projects/alpha?draft=1');
		expect(response.headers.get('x-robots-tag')).toBe(NOINDEX_CONTENT);
		expect(response.headers.get('cache-control')).toBe('no-store');
		const cookies = response.headers.getSetCookie();
		expect(cookies).toHaveLength(1);
		expect(cookies[0]).toMatch(new RegExp(`^${PREVIEW_COOKIE}=`));
		const home = await get(`/api/preview/${PREVIEW_TOKEN}`, { redirect: 'manual' });
		expect(home.headers.get('location')).toBe('/');
	});

	it('answer 404 to a wrong preview token, without an error', async () => {
		logs.length = 0;
		const response = await get('/api/preview/wrong/skills', { redirect: 'manual' });
		expect(response.status).toBe(404);
		expect(await response.text()).toBe('Not Found\n');
		expect(response.headers.getSetCookie()).toEqual([]);
		expect(errorLogs()).toEqual([]);
	});

	it(
		'serve a referenced share image, immutable, without a body for HEAD',
		withAsset(
			async () =>
				new Response(new Uint8Array([137, 80, 78, 71]), {
					headers: { 'Content-Type': 'image/png', 'Content-Length': '4' },
				}),
			async () => {
				const response = await get(IMAGE_PATH);
				expect(response.status).toBe(200);
				expect(response.headers.get('content-type')).toBe('image/png');
				expect(response.headers.get('cache-control')).toBe(IMMUTABLE_CACHE_CONTROL);
				expect(response.headers.get('content-security-policy')).toBe(NON_DOCUMENT_POLICY);
				expect(new Uint8Array(await response.arrayBuffer())).toEqual(
					new Uint8Array([137, 80, 78, 71]),
				);
				const head = await get(IMAGE_PATH, { method: 'HEAD' });
				expect(head.status).toBe(200);
				expect(await head.text()).toBe('');
			},
		),
	);

	it('redirect an outdated image version and answer 404 to unknown or malformed IDs', async () => {
		logs.length = 0;
		const outdated = await get(`/media/${SHARE_IMAGE.id}/old`, { redirect: 'manual' });
		expect(outdated.status).toBe(307);
		expect(outdated.headers.get('location')).toBe(IMAGE_PATH);
		for (const path of ['/media/unknown/1', '/media/%E0%A4%A/x', `/media/${SHARE_IMAGE.id}%ZZ/1`]) {
			expect((await get(path)).status).toBe(404);
		}
		expect(errorLogs()).toEqual([]);
	});

	it('stop a body, without an error, when the client goes away', async () => {
		const cancelled = Promise.withResolvers<void>();
		const endless = async (): Promise<Response> => {
			const chunk = new Uint8Array(256 * 1024);
			let timer: ReturnType<typeof setInterval> | undefined;
			return new Response(
				new ReadableStream<Uint8Array>({
					start(controller) {
						controller.enqueue(chunk);
						timer = setInterval(() => {
							controller.enqueue(chunk);
						}, 20);
					},
					cancel() {
						clearInterval(timer);
						cancelled.resolve();
					},
				}),
				{ headers: { 'Content-Type': 'image/png' } },
			);
		};
		await withAsset(endless, async () => {
			await new Promise<void>((resolve, reject) => {
				const outgoing = httpRequest(`${base}${IMAGE_PATH}`, (incoming) => {
					incoming.once('data', () => {
						outgoing.destroy();
						resolve();
					});
				});
				outgoing.on('error', (error: NodeJS.ErrnoException) => {
					if (error.code !== 'ECONNRESET') {
						reject(error);
					}
				});
				outgoing.end();
			});
			await cancelled.promise;
			await new Promise((resolve) => setTimeout(resolve, 50));
			expect(errorLogs()).toEqual([]);
		})();
	});

	it(
		'log a body that fails while the client is still there',
		withAsset(
			async () =>
				new Response(
					new ReadableStream<Uint8Array>({
						start(controller) {
							controller.enqueue(new Uint8Array(1024));
							setTimeout(() => {
								controller.error(new Error('upstream failed'));
							}, 20);
						},
					}),
					{ headers: { 'Content-Type': 'image/png' } },
				),
			async () => {
				const response = await get(IMAGE_PATH);
				await expect(response.arrayBuffer()).rejects.toThrow();
				await vi.waitFor(() => {
					expect(errorLogs()).toEqual([
						expect.objectContaining({
							message: 'Request failed',
							fields: expect.objectContaining({
								path: IMAGE_PATH,
								error: expect.objectContaining({ message: 'upstream failed' }),
							}),
						}),
					]);
				});
			},
		),
	);

	it('answer the sitemap and robots.txt, and refuse other methods as documents do', async () => {
		const sitemap = await get('/sitemap.xml');
		expect(sitemap.status).toBe(200);
		expect(sitemap.headers.get('content-type')).toBe('application/xml; charset=utf-8');
		expect(await sitemap.text()).toContain('<loc>https://www.example.com/skills</loc>');
		const robots = await get('/robots.txt');
		expect(robots.headers.get('content-type')).toBe('text/plain; charset=utf-8');
		expect(await robots.text()).toContain('Disallow: /_data/');
		const post = await get('/robots.txt', { method: 'POST' });
		expect(post.status).toBe(405);
		expect(post.headers.get('allow')).toBe('GET, HEAD');
	});
});

describe('paths that do not percent-decode', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('get the 404 page of an unknown path and write nothing on the console', async () => {
		const warn = vi.spyOn(console, 'warn');
		logs.length = 0;
		for (const path of ['/%', '/skills%zz', '/%E0%A4%A', '/projects/%C0%AF', '/api/revalidate%']) {
			const response = await getRawPath(path);
			expect(response.status, path).toBe(404);
			expect(response.contentType, path).toBe('text/html; charset=utf-8');
			expect(response.setCookie, path).toEqual([]);
			expect(documentPayload(response.body)?.data.page, path).toMatchObject({
				kind: 'not-found',
				command: path.slice(1),
			});
		}
		const data = await getRawPath('/_data/%E0%A4%A');
		expect(data.status).toBe(404);
		expect(data.contentType).toBe('application/json; charset=utf-8');
		expect(JSON.parse(data.body).page).toMatchObject({ kind: 'not-found', command: '%E0%A4%A' });
		expect(warn).not.toHaveBeenCalled();
		expect(errorLogs()).toEqual([]);
	});

	it('under an endpoint with parameters, get its plain 404 and never a document or a preview', async () => {
		const warn = vi.spyOn(console, 'warn');
		logs.length = 0;
		for (const path of [
			'/media/%/x',
			`/media/${SHARE_IMAGE.id}%ZZ/1`,
			`/MEDIA/${SHARE_IMAGE.id}/%`,
			'/api/preview/%E0%A4%A/x',
			`/api/preview/${PREVIEW_TOKEN}/%`,
			`/api/preview/${PREVIEW_TOKEN}%`,
			`/API/Preview/${PREVIEW_TOKEN}/skills/%E0%A4%A`,
		]) {
			const response = await getRawPath(path);
			expect(response.status, path).toBe(404);
			expect(response.contentType, path).toBe('text/plain; charset=utf-8');
			expect(response.body, path).toBe('Not Found\n');
			expect(response.setCookie, path).toEqual([]);
		}
		expect(warn).not.toHaveBeenCalled();
		expect(errorLogs()).toEqual([]);
	});
});
