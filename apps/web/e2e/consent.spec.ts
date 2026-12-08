import type { APIRequestContext, Locator, Page } from '@playwright/test';
import {
	adminAuthorization,
	readSiteSettings,
	type SiteSettingsPatch,
	updateSiteSettings,
} from './support/directus.ts';
import { expect, test } from './support/fixtures.ts';
import { SEED } from './support/seed.ts';
import { statusBar, waitForTerminal } from './support/terminal.ts';

/**
 * Consent and analytics with fake IDs: the tests set them in Directus, answer
 * the requests to Cookiebot and Google Tag Manager with stubs, and restore
 * the original settings afterwards.
 */

const FIELDS = ['gtm_container_id', 'cookiebot_id'] as const;
const GTM_ID = 'GTM-E2ETEST1';
const COOKIEBOT_ID = '00000000-0000-4000-8000-0000000e2e01';
const TRACKING_HOSTS = /^https:\/\/(consent\.cookiebot\.com|www\.googletagmanager\.com)\//;

/** Time a settings change may take to reach the website. */
const PROPAGATION_TIMEOUT_MS = 15_000;

interface TrackingLoad {
	readonly name: string;
	readonly cbid?: string | null;
	readonly src?: string;
	readonly consentDeniedFirst?: boolean;
	readonly nonce?: boolean;
}

declare global {
	interface Window {
		trackingLoads?: TrackingLoad[];
	}
}

const COOKIEBOT_STUB = `(function () {
	var script = document.currentScript;
	(window.trackingLoads = window.trackingLoads || []).push({
		name: 'cookiebot',
		cbid: script && script.getAttribute('data-cbid'),
		nonce: !!(script && script.nonce),
	});
	window.Cookiebot = { renewCalls: 0, renew: function () { this.renewCalls += 1; } };
})();`;

const GTM_STUB = `(function () {
	var denied = (window.dataLayer || []).some(function (entry) {
		var state = entry && entry[0] === 'consent' && entry[1] === 'default' ? entry[2] : null;
		return !!state && state.ad_storage === 'denied' && state.analytics_storage === 'denied' &&
			state.ad_user_data === 'denied' && state.ad_personalization === 'denied';
	});
	(window.trackingLoads = window.trackingLoads || []).push({
		name: 'gtm',
		src: document.currentScript && document.currentScript.src,
		consentDeniedFirst: denied,
	});
})();`;

async function stubTracking(page: Page): Promise<string[]> {
	const requested: string[] = [];
	await page.route(TRACKING_HOSTS, async (route) => {
		const url = route.request().url();
		requested.push(url);
		await route.fulfill({
			contentType: 'text/javascript',
			body: url.startsWith('https://consent.cookiebot.com/') ? COOKIEBOT_STUB : GTM_STUB,
		});
	});
	return requested;
}

/** Waits until the website renders the tracking script with `cookiebotId`, or without one. */
async function waitForTracking(
	request: APIRequestContext,
	cookiebotId: string | null,
): Promise<void> {
	await expect
		.poll(
			async () => {
				const html = await (await request.get('/')).text();
				return /data-cookiebot-id="([^"]*)"/.exec(html)?.[1] ?? null;
			},
			{ timeout: PROPAGATION_TIMEOUT_MS, intervals: [250] },
		)
		.toBe(cookiebotId);
}

/** Runs `body` with the tracking IDs of `patch`, then restores the previous settings. */
async function withTracking(
	request: APIRequestContext,
	patch: SiteSettingsPatch,
	body: () => Promise<void>,
): Promise<void> {
	const authorization = await adminAuthorization(request);
	const original = await readSiteSettings(request, authorization, FIELDS);
	try {
		await updateSiteSettings(request, authorization, patch);
		const both =
			typeof patch.gtm_container_id === 'string' && typeof patch.cookiebot_id === 'string';
		await waitForTracking(request, both ? (patch.cookiebot_id ?? null) : null);
		await body();
	} finally {
		await updateSiteSettings(request, authorization, original);
		await waitForTracking(request, null);
	}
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
		await expect(page.locator('script[data-cookiebot-id]')).toHaveCount(0);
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
				const requested = await stubTracking(page);
				await page.goto('/');
				await waitForTerminal(page);
				await expect.poll(() => page.evaluate(() => window.trackingLoads?.length ?? 0)).toBe(2);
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
