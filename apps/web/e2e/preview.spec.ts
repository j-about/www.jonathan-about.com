import { expect, test } from './support/fixtures.ts';
import { stackEnvironment } from './support/stack.ts';

const { previewToken, webUrl, directusUrl } = stackEnvironment();

/**
 * A stand-in for the Studio's Visual Editor, served on the Directus origin
 * (the only one `frame-ancestors` allows): it frames `/skills` and answers the
 * Visual Editing library as the Studio does, confirming the connection and
 * activating every element whose fields the library asks about.
 */
const VISUAL_EDITOR_PAGE = `<!doctype html>
<html lang="en"><head><title>Visual Editor</title></head><body>
<iframe id="site" title="site" src="${webUrl}/skills" style="width:1200px;height:700px"></iframe>
<script>
addEventListener('message', function (event) {
	if (event.origin !== ${JSON.stringify(new URL(webUrl).origin)}) return;
	var site = document.getElementById('site').contentWindow;
	var action = event.data && event.data.action;
	if (action === 'connect') site.postMessage({ action: 'confirm', data: {} }, event.origin);
	if (action === 'checkFieldAccess') {
		var keys = event.data.data.map(function (item) { return item.key; });
		site.postMessage({ action: 'activateElements', data: keys }, event.origin);
	}
});
</script>
</body></html>`;

/** Loads a `data:` SVG image in the document of `element`: `blocked` when the policy refuses it. */
function loadSvgDataImage(element: Element): Promise<'loaded' | 'blocked'> {
	return new Promise((resolve) => {
		const image = element.ownerDocument.createElement('img');
		image.addEventListener('load', () => resolve('loaded'));
		image.addEventListener('error', () => resolve('blocked'));
		image.src =
			'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"></svg>';
	});
}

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

	test('the Visual Editor draws its edit buttons with their icons', async ({
		page,
		browser,
		browserName,
	}) => {
		if (browserName === 'chromium') {
			// The stand-in has no network address, so Chromium's Local Network Access checks would
			// refuse its frame of the website, which runs on the loopback address.
			await page.context().grantPermissions(['local-network-access']);
		}
		await page.goto(`/api/preview/${previewToken}/`);
		const editorUrl = `${directusUrl}/visual-editor-stand-in`;
		await page.route(editorUrl, (route) =>
			route.fulfill({ contentType: 'text/html', body: VISUAL_EDITOR_PAGE }),
		);
		await page.goto(editorUrl);
		const button = page
			.frameLocator('#site')
			.locator('.directus-visual-editing-edit-button')
			.first();
		await expect(button).toBeAttached();
		expect(await button.evaluate((element) => getComputedStyle(element).backgroundImage)).toMatch(
			/^url\("data:image\/svg\+xml,/,
		);
		expect(await button.evaluate(loadSvgDataImage)).toBe('loaded');

		const visitor = await browser.newContext();
		const publicPage = await visitor.newPage();
		await publicPage.goto('/skills');
		expect(await publicPage.locator('body').evaluate(loadSvgDataImage)).toBe('blocked');
		await visitor.close();
	});
});
