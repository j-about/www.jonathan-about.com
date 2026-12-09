import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SkillGroupContent } from '../app/lib/content.ts';
import { DOCUMENT_PAYLOAD_ID, parseDocumentPayload } from '../app/lib/route-data.ts';
import { NOINDEX_CONTENT } from '../app/lib/seo.ts';
import type { ContentReader } from '../app/server/content.server.ts';
import { NON_DOCUMENT_POLICY } from '../app/server/csp.server.ts';
import { ContentUnavailableError } from '../app/server/errors.server.ts';
import type { ServerServices } from '../app/server/scope.server.ts';
import { createSiteRouter } from '../app/server/site.server.ts';
import { createPreviewCookieValue, PREVIEW_COOKIE } from '../app/server/tokens.server.ts';
import { PREVIEW_TOKEN, READER, type RecordedLog, SKILL_GROUPS, testServices } from './fixtures.ts';

const unavailable = async (): Promise<never> => {
	throw new ContentUnavailableError('site_settings');
};

/** Content of the requests of the current test. */
let reader: ContentReader = READER;
const logs: RecordedLog[] = [];

const services: ServerServices = testServices({ reader: () => reader, logs });

let base = '';
let close: () => void = () => {};

beforeAll(async () => {
	const app = express();
	app.use(
		createSiteRouter({
			services,
			scripts: { bootstrapModules: ['/assets/entry.js'], modulePreloads: ['/assets/chunk.js'] },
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
		});
		expect(payload?.data).toEqual(await (await get('/_data/projects/alpha')).json());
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
