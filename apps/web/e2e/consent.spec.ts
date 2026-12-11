import type { APIRequestContext, Locator, Page, Route } from '@playwright/test';
import {
	adminAuthorization,
	readSiteSettings,
	type SiteSettingsPatch,
	updateSiteSettings,
} from './support/directus.ts';
import { expect, test } from './support/fixtures.ts';
import { SEED } from './support/seed.ts';
import { statusBar, waitForTerminal } from './support/terminal.ts';
import {
	COOKIEBOT_ID,
	GTM_ID,
	renderedCookiebotId,
	stubTracking,
	TRACKING_FIELDS,
	TRACKING_HOSTS,
	waitForTracking,
} from './support/tracking.ts';

/**
 * Consent and analytics with fake IDs: the tests set them in Directus, answer
 * the requests to Cookiebot and Google Tag Manager with stubs
 * (`support/tracking.ts`), and restore the original settings afterwards. The
 * stubs and the website's client entry record when they run in
 * `window.scriptOrder`; the stubs are answered after `TRACKING_LATENCY_MS`, a
 * slow third party next to the site's own files.
 */

/** The client entry of the website, which the bootstrap module loads. */
const CLIENT_ENTRY = /\/assets\/entry\.client-[^/]+\.js$/;

/** Time the stubs of Cookiebot and Tag Manager take to answer. */
const TRACKING_LATENCY_MS = 1_000;

/** Statement prepended to the client entry: records when it runs. */
const ENTRY_MARK = "(window.scriptOrder = window.scriptOrder || []).push('entry');\n";

/** Serves the client entry with `ENTRY_MARK` prepended. */
async function markClientEntry(route: Route): Promise<void> {
	const response = await route.fetch();
	const headers = Object.fromEntries(
		Object.entries(response.headers()).filter(
			([name]) => name !== 'content-encoding' && name !== 'content-length',
		),
	);
	await route.fulfill({ response, headers, body: `${ENTRY_MARK}${await response.text()}` });
}

/** The names of `scriptOrder` once the stubs and the client entry have all run. */
async function scriptOrder(page: Page): Promise<readonly string[]> {
	await expect
		.poll(() => page.evaluate(() => window.scriptOrder?.length ?? 0), {
			timeout: TRACKING_LATENCY_MS + 10_000,
		})
		.toBe(3);
	return page.evaluate(() => window.scriptOrder ?? []);
}

/** Runs `body` with the tracking IDs of `patch`, then restores the previous settings. */
async function withTracking(
	request: APIRequestContext,
	patch: SiteSettingsPatch,
	body: () => Promise<void>,
): Promise<void> {
	const authorization = await adminAuthorization(request);
	const original = await readSiteSettings(request, authorization, TRACKING_FIELDS);
	try {
		await updateSiteSettings(request, authorization, patch);
		await waitForTracking(request, renderedCookiebotId(patch));
		await body();
	} finally {
		await updateSiteSettings(request, authorization, original);
		await waitForTracking(request, renderedCookiebotId(original));
	}
}

/** Cookiebot ran first, before the client entry and Tag Manager. */
function expectCookiebotFirst(order: readonly string[]): void {
	expect(order[0]).toBe('cookiebot');
	expect([...order].sort()).toEqual(['cookiebot', 'entry', 'gtm']);
}

function cookieSettings(page: Page): Locator {
	return statusBar(page).getByRole('button', { name: SEED.labels.cookieSettings });
}

test.describe('consent and analytics', () => {
	test.describe.configure({ mode: 'serial' });

	test('without the IDs nothing loads and cookie settings is hidden', async ({ page }) => {
		const requested = await stubTracking(page);
		await page.goto('/');
		await waitForTerminal(page);
		expect(requested).toEqual([]);
		await expect(page.locator('script#Cookiebot')).toHaveCount(0);
		await expect(cookieSettings(page)).toHaveCount(0);
	});

	test('with one ID only nothing loads', async ({ page, request }) => {
		await withTracking(request, { gtm_container_id: GTM_ID, cookiebot_id: null }, async () => {
			const requested = await stubTracking(page);
			await page.goto('/');
			await waitForTerminal(page);
			expect(requested).toEqual([]);
			await expect(cookieSettings(page)).toHaveCount(0);
		});
	});

	test('Cookiebot loads first, Consent Mode defaults are denied before Tag Manager', async ({
		page,
		request,
	}) => {
		await withTracking(
			request,
			{ gtm_container_id: GTM_ID, cookiebot_id: COOKIEBOT_ID },
			async () => {
				const cspErrors: string[] = [];
				page.on('console', (message) => {
					if (message.type() === 'error' && /Content[- ]Security[- ]Policy/i.test(message.text())) {
						cspErrors.push(message.text());
					}
				});
				const requested = await stubTracking(page, TRACKING_LATENCY_MS);
				await page.route(CLIENT_ENTRY, markClientEntry);
				await page.goto('/');
				expectCookiebotFirst(await scriptOrder(page));
				await waitForTerminal(page);
				const loads = await page.evaluate(() => window.trackingLoads ?? []);
				expect(loads.map((load) => load.name)).toEqual(['cookiebot', 'gtm']);
				expect(loads[0]?.cbid).toBe(COOKIEBOT_ID);
				expect(loads[0]?.nonce).toBe(true);
				expect(loads[1]?.src).toContain(`id=${GTM_ID}`);
				expect(loads[1]?.consentDeniedFirst).toBe(true);
				expect(requested[0]).toMatch(/^https:\/\/consent\.cookiebot\.com\/uc\.js/);
				expect(cspErrors).toEqual([]);

				await expect(cookieSettings(page)).toBeVisible();
				await cookieSettings(page).click();
				const renewCalls = await page.evaluate(() => {
					const cookiebot: unknown = window.Cookiebot;
					return typeof cookiebot === 'object' && cookiebot !== null && 'renewCalls' in cookiebot
						? cookiebot.renewCalls
						: null;
				});
				expect(renewCalls).toBe(1);
			},
		);
	});

	test.describe('on the gate', () => {
		test.use({ introSeen: false });

		test('Cookiebot runs before the client entry', async ({ page, request }) => {
			await withTracking(
				request,
				{ gtm_container_id: GTM_ID, cookiebot_id: COOKIEBOT_ID },
				async () => {
					await stubTracking(page, TRACKING_LATENCY_MS);
					await page.route(CLIENT_ENTRY, markClientEntry);
					await page.goto('/skills');
					expectCookiebotFirst(await scriptOrder(page));
					await expect(page.locator('html')).toHaveAttribute('data-gate', '');
				},
			);
		});
	});

	test('cookie settings opens the legal page when Cookiebot is blocked', async ({
		page,
		request,
	}) => {
		await withTracking(
			request,
			{ gtm_container_id: GTM_ID, cookiebot_id: COOKIEBOT_ID },
			async () => {
				await page.route(TRACKING_HOSTS, (route) => route.abort('blockedbyclient'));
				await page.goto('/');
				await waitForTerminal(page);
				await cookieSettings(page).click();
				await expect(page).toHaveURL('/legal');
			},
		);
	});
});
