import type { Page } from '@playwright/test';
import { audioStates, recordAudioContexts } from '../support/audio.ts';
import { expectNoAxeViolations } from '../support/axe.ts';
import { expect, test } from '../support/fixtures.ts';
import { cspViolations, recordCspViolations } from '../support/intro.ts';
import { SEED } from '../support/seed.ts';
import { restartWebsite, stackEnvironment, startDirectus, stopDirectus } from '../support/stack.ts';
import { expectPageScrollsAsDocument, failClientEntry, startFailed } from '../support/start.ts';

/**
 * The website while Directus is down. These tests stop and start containers,
 * so they run one after the other, after every other test.
 */
test.describe.configure({ mode: 'serial' });

const PAGES = [
	...SEED.pages.map((entry) => entry.route),
	...SEED.projects.map((project) => `/projects/${project.slug}`),
];

test.afterAll(async () => {
	await startDirectus();
});

test('cached content is served while Directus is down, preview content is not', async ({
	request,
}) => {
	for (const path of PAGES) {
		expect((await request.get(path)).status(), path).toBe(200);
	}

	await stopDirectus();
	await expect.poll(async () => (await request.get('/readyz')).status()).toBe(503);
	expect((await request.get('/healthz')).status()).toBe(200);

	for (const path of PAGES) {
		const response = await request.get(path);
		expect(response.status(), path).toBe(200);
	}
	expect(await (await request.get('/')).text()).toContain(SEED.fullName);

	const entry = await request.get(`/api/preview/${stackEnvironment().previewToken}/`, {
		maxRedirects: 0,
	});
	expect(entry.status()).toBe(302);
	const preview = await request.get('/');
	expect(preview.status(), 'preview mode reads Directus, not the cache').toBe(503);
});

/**
 * Expects the document at `path`, its client entry failing, laid out by the
 * inline script of `<head>` as without JavaScript (`app/lib/start.ts`), with
 * no violation of the policy.
 */
async function expectLaidOutWithoutApplication(
	page: Page,
	path: string,
	status: number,
): Promise<void> {
	await recordCspViolations(page);
	await failClientEntry(page);
	const response = await page.goto(path);
	expect(response?.status(), path).toBe(status);
	await expect.poll(() => startFailed(page)).toBe(true);
	await expectPageScrollsAsDocument(page);
	expect(await cspViolations(page), 'violations of the policy').toEqual([]);
}

test('a page served from the cache is laid out as without JavaScript when its client entry fails', async ({
	page,
}) => {
	await expectLaidOutWithoutApplication(page, '/legal', 200);
});

test('an empty cache while Directus is down answers the 503 page', async ({ page, request }) => {
	await restartWebsite();
	expect((await request.get('/healthz')).status()).toBe(200);

	const response = await page.goto('/skills');
	expect(response?.status()).toBe(503);
	expect(response?.headers()['retry-after']).toBe('30');
	expect(response?.headers()['cache-control']).toBe('private, no-cache');
	await expect(page.locator('.prompt')).toContainText('jonathan@about:~$');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('503: service unavailable');
	await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
	const background = await page.evaluate(
		() => getComputedStyle(document.documentElement).backgroundColor,
	);
	expect(background).toBe('rgb(0, 0, 0)');
	await expectNoAxeViolations(page, 'the 503 page');
	await page.setViewportSize({ width: 390, height: 844 });
	await expectNoAxeViolations(page, 'the 503 page at 390x844');
});

test('the 503 page is laid out as without JavaScript when its client entry fails', async ({
	page,
}) => {
	await expectLaidOutWithoutApplication(page, '/skills', 503);
});

test('the 503 page has the console of every page, and its sound toggle stops the hum', async ({
	page,
}) => {
	await stopDirectus();
	await restartWebsite();
	await recordAudioContexts(page);
	const response = await page.goto('/skills');
	expect(response?.status()).toBe(503);
	await expect(page.getByRole('main')).toHaveCount(1);
	await expect(page.getByRole('navigation'), 'no menu without the pages').toHaveCount(0);
	const consoleArea = page.getByRole('contentinfo');
	await expect(consoleArea).toBeVisible();
	await expect(consoleArea.locator('[data-pager-position]')).toHaveText('1/1');
	await expect(consoleArea.getByRole('link', { name: 'legal', exact: true })).toBeVisible();
	await expect(consoleArea.getByRole('button', { name: 'replay' })).toHaveAttribute(
		'aria-disabled',
		'true',
	);
	const toggle = consoleArea.getByRole('button', { name: 'sound' });
	await expect(toggle).toHaveAttribute('aria-pressed', 'true');
	await expect(toggle).toHaveText('[ sound: on ]');
	expect(await audioStates(page), 'nothing plays before an interaction').toEqual([]);

	await page.keyboard.press('Tab');
	await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
	await expect.poll(() => audioStates(page)).toEqual(['running']);
	await toggle.click();
	await expect(toggle).toHaveAttribute('aria-pressed', 'false');
	await expect(toggle).toHaveText('[ sound: off ]');
	await expect.poll(() => audioStates(page)).toEqual(['suspended']);
});

test('the website serves content again once Directus is back', async ({ request }) => {
	await startDirectus();
	await expect
		.poll(async () => (await request.get('/skills')).status(), { timeout: 60_000 })
		.toBe(200);
	expect((await request.get('/readyz')).status()).toBe(200);
});
