import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ReactNode } from 'react';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type DocumentRender, type DocumentRequest, renderDocument } from '../app/entry.server.tsx';
import type { DocumentPayload, RouteData } from '../app/lib/route-data.ts';
import type { PageSeo } from '../app/lib/seo.ts';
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
let base = '';
let close: () => void = () => {};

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
	const server = createServer((request, response) => {
		const documentRequest: DocumentRequest = {
			method: request.method ?? 'GET',
			location: request.url ?? '/',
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
