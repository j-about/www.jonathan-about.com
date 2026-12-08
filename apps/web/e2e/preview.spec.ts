import { expect, test } from './support/fixtures.ts';
import { stackEnvironment } from './support/stack.ts';

const { previewToken } = stackEnvironment();

test.describe('preview', () => {
	test('a wrong token is an ordinary 404', async ({ request }) => {
		const response = await request.get(`/api/preview/${'0'.repeat(64)}/skills`, {
			maxRedirects: 0,
		});
		expect(response.status()).toBe(404);
		expect(response.headers()['set-cookie']).toBeUndefined();
		expect((await request.get('/api/preview/short/skills', { maxRedirects: 0 })).status()).toBe(
			404,
		);
	});

	test('the entry point sets a short-lived HttpOnly cookie and redirects', async ({ request }) => {
		const response = await request.get(`/api/preview/${previewToken}/skills?x=1`, {
			maxRedirects: 0,
		});
		expect(response.status()).toBe(302);
		expect(response.headers().location).toBe('/skills?x=1');
		expect(response.headers()['cache-control']).toBe('no-store');
		const cookie = response.headers()['set-cookie'] ?? '';
		expect(cookie).toMatch(/^ja_preview=[0-9]+\.[A-Za-z0-9_-]{43}; /);
		expect(cookie).toContain('HttpOnly');
		expect(cookie).toContain('SameSite=Lax');
		expect(cookie).toContain('Max-Age=3600');
		expect(cookie).not.toContain(previewToken);
	});

	test('preview pages are not indexed, not stored and editable', async ({ page, browser }) => {
		await page.goto(`/api/preview/${previewToken}/`);
		await expect(page).toHaveURL('/');
		const [cookie] = (await page.context().cookies()).filter(
			(entry) => entry.name === 'ja_preview',
		);
		expect(cookie?.httpOnly).toBe(true);
		expect(cookie?.sameSite).toBe('Lax');

		const response = await page.goto('/skills');
		expect(response?.headers()['x-robots-tag']).toBe('noindex, nofollow');
		expect(response?.headers()['cache-control']).toBe('private, no-store');
		await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
			'content',
			'noindex, nofollow',
		);
		await expect(page.locator('[data-directus]').first()).toHaveAttribute(
			'data-directus',
			/^collection:skill_groups;item:[0-9]+;fields:/,
		);

		const visitor = await browser.newContext();
		const publicPage = await visitor.newPage();
		const publicResponse = await publicPage.goto('/skills');
		expect(publicResponse?.headers()['x-robots-tag']).toBeUndefined();
		await expect(publicPage.locator('meta[name="robots"]')).toHaveCount(0);
		await expect(publicPage.locator('[data-directus]')).toHaveCount(0);
		await visitor.close();
	});
});
