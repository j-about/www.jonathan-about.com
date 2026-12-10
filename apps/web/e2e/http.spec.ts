import type { APIRequestContext, APIResponse } from '@playwright/test';
import { GOOGLE_DOMAINS } from '../app/server/google-domains.server.ts';
import { expect, test } from './support/fixtures.ts';
import { SEED } from './support/seed.ts';
import { stackEnvironment } from './support/stack.ts';

const { webUrl } = stackEnvironment();

function directives(policy: string): Map<string, string[]> {
	return new Map(
		policy
			.split(';')
			.map((directive) => directive.trim())
			.filter((directive) => directive !== '')
			.map((directive) => {
				const [name = '', ...sources] = directive.split(/\s+/);
				return [name, sources];
			}),
	);
}

function header(response: APIResponse, name: string): string {
	const values = response
		.headersArray()
		.filter((entry) => entry.name.toLowerCase() === name.toLowerCase());
	expect(values, `exactly one ${name} header`).toHaveLength(1);
	return values[0]?.value ?? '';
}

function expectSecurityHeaders(response: APIResponse): void {
	expect(header(response, 'strict-transport-security')).toMatch(
		/^max-age=([0-9]+); includeSubDomains$/,
	);
	const maxAge = Number(
		/max-age=([0-9]+)/.exec(header(response, 'strict-transport-security'))?.[1],
	);
	expect(maxAge).toBeGreaterThanOrEqual(31_536_000);
	expect(header(response, 'x-content-type-options')).toBe('nosniff');
	expect(header(response, 'referrer-policy')).toBe('strict-origin-when-cross-origin');
	expect(header(response, 'permissions-policy')).toContain('camera=()');
	expect(response.headers()['x-powered-by']).toBeUndefined();
}

test.describe('security headers', () => {
	test('documents get a nonce-based policy whose nonce is on every script', async ({
		page,
		request,
	}) => {
		const response = await request.get('/');
		expectSecurityHeaders(response);
		const policy = directives(header(response, 'content-security-policy'));
		const nonceSource = policy.get('script-src')?.find((source) => source.startsWith("'nonce-"));
		expect(nonceSource).toBeDefined();
		expect(policy.get('script-src')).toContain("'strict-dynamic'");
		expect(policy.get('object-src')).toEqual(["'none'"]);
		expect(policy.get('base-uri')).toEqual(["'none'"]);
		expect(policy.get('frame-ancestors')).toEqual([stackEnvironment().directusUrl]);
		expect(header(response, 'cache-control')).toBe('private, no-cache');

		const nonce = nonceSource?.slice("'nonce-".length, -1) ?? '';
		const html = await response.text();
		const scripts = [...html.matchAll(/<script\b[^>]*>/g)]
			.map((match) => match[0])
			.filter(
				(script) =>
					!script.includes('type="application/ld+json"') &&
					!script.includes('type="application/json"'),
			);
		expect(scripts.length).toBeGreaterThan(0);
		for (const script of scripts) {
			expect(script).toContain(`nonce="${nonce}"`);
		}

		const second = await request.get('/');
		expect(header(second, 'content-security-policy')).not.toContain(nonce);

		const violations: string[] = [];
		page.on('console', (message) => {
			if (message.type() === 'error') {
				violations.push(message.text());
			}
		});
		await page.goto('/', { waitUntil: 'networkidle' });
		expect(violations).toEqual([]);
	});

	test('documents allow the origins Google documents for Tag Manager and Google Analytics 4', async ({
		request,
	}) => {
		const policy = directives(header(await request.get('/'), 'content-security-policy'));
		const analytics = [
			'https://www.googletagmanager.com',
			'https://*.google-analytics.com',
			...GOOGLE_DOMAINS.map((domain) => `https://*.${domain}`),
			'https://*.g.doubleclick.net',
		];
		expect(policy.get('img-src')).toEqual(expect.arrayContaining(analytics));
		expect(policy.get('connect-src')).toEqual(
			expect.arrayContaining([...analytics, 'https://pagead2.googlesyndication.com']),
		);
		expect(policy.get('frame-src')).toContain('https://www.googletagmanager.com');
	});

	test('other responses get the restrictive policy', async ({ request }) => {
		for (const path of ['/robots.txt', '/sitemap.xml', '/healthz', '/favicon.svg']) {
			const response = await request.get(path);
			expectSecurityHeaders(response);
			expect(header(response, 'content-security-policy')).toBe(
				"default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
			);
		}
	});

	test('hashed assets are immutable', async ({ request }) => {
		const html = await (await request.get('/')).text();
		const asset = /\/assets\/[^"]+\.js/.exec(html)?.[0];
		expect(asset).toBeDefined();
		const response = await request.get(asset ?? '');
		expect(response.status()).toBe(200);
		expect(header(response, 'cache-control')).toBe('public, max-age=31536000, immutable');
	});
});

test.describe('licences', () => {
	const BANNER = '/*! Licences of the bundled dependencies: /licenses.txt */';

	test('the licences of the bundled npm packages are served at /licenses.txt', async ({
		request,
	}) => {
		const response = await request.get('/licenses.txt');
		expect(response.status()).toBe(200);
		expectSecurityHeaders(response);
		expect(header(response, 'content-type')).toBe('text/plain; charset=utf-8');
		expect(header(response, 'cache-control')).toBe('public, max-age=3600');
		expect(header(response, 'content-security-policy')).toBe(
			"default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
		);
		const text = await response.text();
		for (const title of ['react 19.3.1 (MIT)', 'react-dom 19.3.1 (MIT)', 'three 0.187.0 (MIT)']) {
			expect(text).toContain(`\n${title}\n`);
		}
		expect(text).toContain('Copyright (c) Meta Platforms, Inc. and affiliates.');
		expect(text).toContain('Copyright © 2010-2026 three.js authors');
	});

	test('the scripts that bundle them point to that file', async ({ request }) => {
		const html = await (await request.get('/')).text();
		const entryPath = /<script type="module" src="(\/assets\/entry\.client-[^"]+\.js)"/.exec(
			html,
		)?.[1];
		expect(entryPath).toBeDefined();
		const entry = await (await request.get(entryPath ?? '')).text();
		expect(entry).toContain(`${BANNER}\n`);
		const threePath = /assets\/three-[^"]+\.js/.exec(entry)?.[0];
		expect(threePath).toBeDefined();
		const three = await (await request.get(`/${threePath ?? ''}`)).text();
		expect(three.startsWith(`${BANNER}\n`)).toBe(true);
	});
});

test.describe('search engines', () => {
	test('pages carry their title, description, canonical URL and social cards', async ({ page }) => {
		await page.goto('/skills');
		const skills = SEED.pages.find((entry) => entry.route === '/skills');
		await expect(page).toHaveTitle(skills?.seoTitle ?? '');
		await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${webUrl}/skills`);
		await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /.+/);
		await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
			'content',
			`${webUrl}/skills`,
		);
		await expect(page.locator('meta[name="twitter:creator"]')).toHaveAttribute(
			'content',
			SEED.xCreator,
		);
		await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
		const image = await page.locator('meta[property="og:image"]').getAttribute('content');
		expect(image).toMatch(new RegExp(`^${webUrl}/media/[0-9a-f-]{36}/[0-9a-z]+$`));
	});

	test('the home page describes the Person and the WebSite in JSON-LD', async ({ page }) => {
		await page.goto('/');
		const json = await page.locator('script[type="application/ld+json"]').textContent();
		const graph: unknown = JSON.parse(json ?? '');
		expect(graph).toMatchObject({
			'@context': 'https://schema.org',
			'@graph': [
				{ '@type': 'Person', name: SEED.fullName, jobTitle: SEED.jobTitle },
				{ '@type': 'WebSite', url: `${webUrl}/` },
			],
		});
	});

	test('sitemap.xml lists every page and project', async ({ request }) => {
		const response = await request.get('/sitemap.xml');
		expect(response.status()).toBe(200);
		expect(header(response, 'content-type')).toBe('application/xml; charset=utf-8');
		const locations = [...(await response.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map(
			(match) => match[1],
		);
		expect(locations).toEqual([
			...SEED.pages.map((entry) => new URL(entry.route, `${webUrl}/`).href),
			...SEED.projects.map((project) => `${webUrl}/projects/${project.slug}`),
		]);
	});

	test('robots.txt announces the sitemap and keeps crawlers out of the API', async ({
		request,
	}) => {
		const response = await request.get('/robots.txt');
		expect(response.status()).toBe(200);
		const body = await response.text();
		expect(body).toContain('Disallow: /api/');
		expect(body).toContain(`Sitemap: ${webUrl}/sitemap.xml`);
	});
});

test.describe('media proxy', () => {
	async function shareImagePath(request: APIRequestContext): Promise<string> {
		const html = await (await request.get('/')).text();
		const url = /<meta property="og:image" content="([^"]+)"/.exec(html)?.[1];
		expect(url).toBeDefined();
		return new URL(url ?? '').pathname;
	}

	test('serves the share image as an immutable JPEG', async ({ request }) => {
		const response = await request.get(await shareImagePath(request));
		expect(response.status()).toBe(200);
		expect(header(response, 'content-type')).toBe('image/jpeg');
		expect(header(response, 'cache-control')).toBe('public, max-age=31536000, immutable');
		expect(response.headers()['set-cookie']).toBeUndefined();
		const body = await response.body();
		expect(body.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
	});

	test('redirects an outdated version to the current one', async ({ request }) => {
		const path = await shareImagePath(request);
		const [, , id = ''] = path.split('/');
		const response = await request.get(`/media/${id}/0`, { maxRedirects: 0 });
		expect(response.status()).toBe(307);
		expect(response.headers().location).toBe(path);
	});

	test('does not know files that content does not reference', async ({ request }) => {
		const response = await request.get('/media/11111111-2222-4333-8444-555555555555/abc');
		expect(response.status()).toBe(404);
	});
});

test.describe('health', () => {
	test('healthz and readyz answer while Directus is up', async ({ request }) => {
		const health = await request.get('/healthz');
		expect(health.status()).toBe(200);
		expect(await health.json()).toEqual({ status: 'ok' });
		const ready = await request.get('/readyz');
		expect(ready.status()).toBe(200);
		expect(header(ready, 'cache-control')).toBe('no-store');
	});
});

test.describe('revalidation endpoint', () => {
	test('refuses requests without the token', async ({ request }) => {
		const anonymous = await request.post('/api/revalidate', { data: {} });
		expect(anonymous.status()).toBe(401);
		expect(header(anonymous, 'www-authenticate')).toBe('Bearer');
		const wrong = await request.post('/api/revalidate', {
			headers: { Authorization: `Bearer ${'0'.repeat(64)}` },
		});
		expect(wrong.status()).toBe(401);
		expect((await request.get('/api/revalidate')).status()).toBe(405);
	});

	test('accepts the token and the notice of the Directus flow', async ({ request }) => {
		const response = await request.post('/api/revalidate', {
			headers: { Authorization: `Bearer ${stackEnvironment().revalidateToken}` },
			data: { event: 'items.update', collection: 'profile' },
		});
		expect(response.status()).toBe(204);
	});
});
