import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ReactNode } from 'react';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	type DocumentLocation,
	type DocumentRender,
	type DocumentRequest,
	renderDocument,
} from '../app/entry.server.tsx';
import { GATE_SCRIPT, GATE_STYLE } from '../app/lib/gate.ts';
import type { DocumentPayload, RouteData } from '../app/lib/route-data.ts';
import type { PageSeo } from '../app/lib/seo.ts';
import { START_SCRIPT } from '../app/lib/start.ts';
import { loadRoute } from '../app/server/route.server.ts';
import { createRequestScope } from '../app/server/scope.server.ts';
import { closeSignal } from '../app/server/web-adapter.server.ts';
import { READER, type RecordedLog, testServices } from './fixtures.ts';

/** Whether the pages wait forever for data that never comes; the 500 page always renders. */
const pages = vi.hoisted(() => ({ suspend: false }));

vi.mock('../app/pages.tsx', async (importOriginal) => {
	const actual = await importOriginal<typeof import('../app/pages.tsx')>();
	const { use } = await import('react');
	const { useRouteData } = await import('../app/lib/route-data-context.tsx');
	const never = new Promise<never>(() => {});
	function PageRoutes(): ReactNode {
		const { page } = useRouteData();
		if (pages.suspend && page.kind !== 'error') {
			use(never);
		}
		return <actual.PageRoutes />;
	}
	return { ...actual, PageRoutes };
});

const BROWSER = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/150.0 Safari/537.36';
const CRAWLER = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';

interface Report {
	readonly error: unknown;
	readonly streaming: boolean;
}

/** What the next document request renders, and what its render reported. */
let payload: DocumentPayload;
let timeoutMs = 5_000;
let reports: Report[] = [];
let rendered: Promise<void> = Promise.resolve();

let skillsData: RouteData;
/** Data of `//skills`, a path no page matches. */
let doubleSlashData: RouteData;
let base = '';
let close: () => void = () => {};

/** The location of a request target, as the site router builds it. */
function locationOf(target: string): DocumentLocation {
	const url = new URL(`http://localhost${target}`);
	return { pathname: url.pathname, search: url.search };
}

function render(): DocumentRender {
	return {
		nonce: 'test-nonce',
		payload,
		scripts: { bootstrapModules: ['/assets/entry.js'], modulePreloads: [], introModules: [] },
		setHeaders: (response) => {
			if (!response.hasHeader('Cache-Control')) {
				response.setHeader('Cache-Control', 'private, no-cache');
			}
		},
		reportError: (error, streaming) => {
			reports.push({ error, streaming });
		},
	};
}

function withData(data: RouteData): DocumentPayload {
	return {
		document: { showGate: false, preview: false, visualEditorOrigin: null, introModules: [] },
		data,
	};
}

beforeAll(async () => {
	const logs: RecordedLog[] = [];
	const services = testServices({ reader: () => READER, logs });
	skillsData = await loadRoute(createRequestScope(services, null), '/skills', () => {});
	doubleSlashData = await loadRoute(createRequestScope(services, null), '//skills', () => {});
	const server = createServer((request, response) => {
		const documentRequest: DocumentRequest = {
			method: request.method ?? 'GET',
			location: locationOf(request.url ?? '/'),
			userAgent: request.headers['user-agent'] ?? null,
			signal: closeSignal(response),
		};
		rendered = renderDocument(response, documentRequest, render(), { timeoutMs });
	});
	server.listen(0);
	await new Promise<void>((resolve) => server.once('listening', resolve));
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	close = () => server.close();
});

afterAll(() => {
	close();
});

beforeEach(() => {
	payload = withData(skillsData);
	timeoutMs = 5_000;
	reports = [];
	pages.suspend = false;
});

function get(userAgent: string, init: RequestInit = {}): Promise<Response> {
	return fetch(`${base}/skills`, { ...init, headers: { 'User-Agent': userAgent } });
}

function title(html: string): string | undefined {
	return /<title>([^<]*)<\/title>/.exec(html)?.[1];
}

/** Opening tags of the `<script>` elements of `html`, in document order. */
function scriptTags(html: string): string[] {
	return [...html.matchAll(/<script\b[^>]*>/g)].map((match) => match[0]);
}

/** Opening tags of the scripts that run: not data blocks. */
function runningScriptTags(html: string): string[] {
	return scriptTags(html).filter((tag) => !/type="application\/(?:ld\+)?json"/.test(tag));
}

/** The inline scripts of `<head>`: their opening tag and their code, in document order. */
function headInlineScripts(html: string): { readonly tag: string; readonly code: string }[] {
	const head = html.slice(0, html.indexOf('</head>'));
	return [...head.matchAll(/(<script\b[^>]*>)([\s\S]*?)<\/script>/g)]
		.filter((match) => !/\bsrc=|type="application\/(?:ld\+)?json"/.test(match[1] ?? ''))
		.map((match) => ({ tag: match[1] ?? '', code: match[2] ?? '' }));
}

/** Contents of the inline style elements of `<head>`, in order. */
function headStyles(html: string): string[] {
	const head = html.slice(0, html.indexOf('</head>'));
	return [...head.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((match) => match[1] ?? '');
}

/** The start script of a document, with the nonce of its response. */
const START = { tag: '<script nonce="test-nonce">', code: START_SCRIPT };

/** The client entry, which React writes at the end of `<body>`. */
const BOOTSTRAP_MODULE =
	/^<script type="module" src="\/assets\/entry\.js" nonce="test-nonce"[^>]* async="">$/;

const TRACKING = {
	gtmContainerId: 'GTM-ABCD123',
	cookiebotId: '00000000-0000-4000-8000-000000000001',
};

function withTracking(data: RouteData, showGate: boolean): DocumentPayload {
	const { layout } = data;
	if (layout === null) {
		throw new Error('The page has no layout');
	}
	return {
		document: { showGate, preview: false, visualEditorOrigin: null, introModules: [] },
		data: { ...data, layout: { ...layout, chrome: { ...layout.chrome, tracking: TRACKING } } },
	};
}

describe('renderDocument', () => {
	it('renders the page with the status of its data', async () => {
		const response = await get(BROWSER);
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
		expect(response.headers.get('cache-control')).toBe('private, no-cache');
		const html = await response.text();
		expect(html).toContain('rel="canonical"');
		expect(html).toContain('<h2 id="skill-group-1"');
		expect(reports).toEqual([]);
	});

	it('runs the Consent Mode defaults, then Cookiebot, before every other script', async () => {
		for (const showGate of [false, true]) {
			payload = withTracking(skillsData, showGate);
			const html = await (await get(BROWSER)).text();
			const tags = runningScriptTags(html);
			const [defaults, cookiebot, tagManager, ...rest] = tags;
			expect(defaults).toBe('<script nonce="test-nonce">');
			expect(html).toContain(
				'<script nonce="test-nonce">(function(){var w=window;w.dataLayer=w.dataLayer||[];',
			);
			expect(cookiebot).toBe(
				`<script id="Cookiebot" src="https://consent.cookiebot.com/uc.js" data-cbid="${TRACKING.cookiebotId}" nonce="test-nonce">`,
			);
			expect(tagManager).toBe(
				`<script nonce="test-nonce" data-gtm-id="${TRACKING.gtmContainerId}">`,
			);
			expect(rest.at(-1)).toMatch(BOOTSTRAP_MODULE);
			expect(rest).toEqual([START.tag, expect.stringMatching(BOOTSTRAP_MODULE)]);
			expect(html.indexOf(cookiebot ?? '')).toBeLessThan(html.indexOf('</head>'));
		}
	});

	it('preloads the terminal face only, with or without the gate', async () => {
		const preloads = (html: string): string[] =>
			[...html.matchAll(/<link [^>]*rel="preload" href="([^"]+)" as="font"[^>]*>/g)].map(
				(match) => /([a-z-]+-400)[^/]*\.woff2$/.exec(match[1] ?? '')?.[1] ?? '',
			);
		expect(preloads(await (await get(BROWSER)).text())).toEqual(['terminal-courier-prime-400']);
		payload = { ...payload, document: { ...payload.document, showGate: true } };
		const gate = await (await get(BROWSER)).text();
		expect(runningScriptTags(gate)).toHaveLength(2);
		expect(preloads(gate)).toEqual(['terminal-courier-prime-400']);
	});

	it('renders no consent or analytics script without the IDs', async () => {
		const html = await (await get(BROWSER)).text();
		expect(html).not.toContain('Cookiebot');
		expect(html).not.toContain('googletagmanager');
		expect(runningScriptTags(html)).toEqual([START.tag, expect.stringMatching(BOOTSTRAP_MODULE)]);
	});

	it('runs the start script on every document, with the gate script on first visits only', async () => {
		const pageHtml = await (await get(BROWSER)).text();
		expect(headInlineScripts(pageHtml)).toEqual([START]);
		expect(pageHtml.indexOf(START_SCRIPT)).toBeLessThan(pageHtml.indexOf('rel="stylesheet"'));
		expect((await (await get(CRAWLER)).text()).includes(START_SCRIPT)).toBe(true);

		payload = { ...payload, document: { ...payload.document, showGate: true } };
		expect(headInlineScripts(await (await get(BROWSER)).text())).toEqual([
			{ ...START, code: `${START_SCRIPT}${GATE_SCRIPT}` },
		]);

		payload = withData(doubleSlashData);
		const notFound = await fetch(`${base}//skills`, { headers: { 'User-Agent': BROWSER } });
		expect(notFound.status).toBe(404);
		expect(headInlineScripts(await notFound.text())).toEqual([START]);

		const { layout, page } = skillsData;
		if (page.kind !== 'page') {
			throw new Error('The skills page has no content');
		}
		const seo = null as unknown as PageSeo;
		payload = withData({ layout, page: { kind: 'page', data: { ...page.data, seo } } });
		const failed = await get(BROWSER);
		expect(failed.status).toBe(500);
		expect(headInlineScripts(await failed.text())).toEqual([START]);
	});

	it('hides the markup of the gate before the stylesheet on first visits only', async () => {
		expect(headStyles(await (await get(BROWSER)).text())).toEqual([]);

		payload = { ...payload, document: { ...payload.document, showGate: true } };
		const html = await (await get(BROWSER)).text();
		expect(headStyles(html)).toEqual([GATE_STYLE]);
		expect(html.indexOf(GATE_STYLE)).toBeLessThan(html.indexOf('rel="stylesheet"'));
	});

	it('renders the 404 page for a path that starts with two slashes', async () => {
		payload = withData(doubleSlashData);
		const response = await fetch(`${base}//skills`, { headers: { 'User-Agent': BROWSER } });
		expect(response.status).toBe(404);
		const html = await response.text();
		expect(title(html)).toBe('skills: command not found | Jane Doe');
		expect(reports).toEqual([]);
	});

	it('renders the 500 page with the layout when the head of the page fails', async () => {
		const { layout, page } = skillsData;
		if (page.kind !== 'page') {
			throw new Error('The skills page has no content');
		}
		const seo = null as unknown as PageSeo;
		payload = withData({ layout, page: { kind: 'page', data: { ...page.data, seo } } });
		for (const userAgent of [BROWSER, CRAWLER]) {
			reports = [];
			const response = await get(userAgent);
			expect(response.status).toBe(500);
			const html = await response.text();
			expect(title(html)).toBe('500: internal error | Jane Doe');
			expect(html).toContain('<meta name="robots" content="noindex, nofollow"/>');
			expect(html).toContain('Something went wrong while rendering this page.');
			expect(reports).toEqual([{ error: expect.any(TypeError), streaming: false }]);
		}
	});

	it('answers a plain 500 when the 500 page fails too', async () => {
		const layout = skillsData.layout;
		if (layout === null) {
			throw new Error('The skills page has no layout');
		}
		const chrome = null as unknown as typeof layout.chrome;
		payload = withData({ layout: { ...layout, chrome }, page: skillsData.page });
		const response = await get(BROWSER);
		expect(response.status).toBe(500);
		expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(await response.text()).toBe('Internal Server Error\n');
		expect(reports.length).toBeGreaterThanOrEqual(2);
		expect(reports.every((report) => !report.streaming)).toBe(true);
	});

	it('streams the shell to browsers and ends the document at the timeout', async () => {
		pages.suspend = true;
		timeoutMs = 50;
		const response = await get(BROWSER);
		expect(response.status).toBe(200);
		const html = await response.text();
		expect(html).toContain('</html>');
		expect(html).not.toContain('<h2 id="skill-group-1"');
		expect(reports).toEqual([
			{
				error: expect.objectContaining({
					message: 'The document was not complete after 50 ms',
				}),
				streaming: true,
			},
		]);
	});

	it('renders the 500 page for crawlers when the document is not complete at the timeout', async () => {
		pages.suspend = true;
		timeoutMs = 50;
		const response = await get(CRAWLER);
		expect(response.status).toBe(500);
		const html = await response.text();
		expect(title(html)).toBe('500: internal error | Jane Doe');
		expect(reports).toEqual([
			{
				error: expect.objectContaining({
					message: 'The document was not complete after 50 ms',
				}),
				streaming: false,
			},
		]);
	});

	it('stops rendering, and reports nothing, when the client goes away', async () => {
		pages.suspend = true;
		const controller = new AbortController();
		const response = get(CRAWLER, { signal: controller.signal });
		await new Promise((resolve) => setTimeout(resolve, 50));
		controller.abort();
		await expect(response).rejects.toThrow();
		await rendered;
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(reports).toEqual([]);
	});
});
