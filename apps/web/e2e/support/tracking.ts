/**
 * Consent and analytics with fake IDs: IDs that pass the validation of
 * `site_settings`, stubs that answer the requests to Cookiebot and Google Tag
 * Manager in place of their servers, and a wait for the website to render the
 * tracking scripts of the settings. The stubs record when they run in
 * `window.scriptOrder` and what they read in `window.trackingLoads`.
 */

import { type APIRequestContext, expect, type Page } from '@playwright/test';
import type { SiteSettingsPatch } from './directus.ts';

/** The fields of `site_settings` that turn tracking on when both hold an ID. */
export const TRACKING_FIELDS = ['gtm_container_id', 'cookiebot_id'] as const;

export const GTM_ID = 'GTM-E2ETEST1';
export const COOKIEBOT_ID = '00000000-0000-4000-8000-0000000e2e01';

/** Both fake IDs: the website loads the stubbed services and shows the cookie settings button. */
export const FAKE_TRACKING: SiteSettingsPatch = {
	gtm_container_id: GTM_ID,
	cookiebot_id: COOKIEBOT_ID,
};

/** Requests to the hosts of the two scripts the website loads: Cookiebot's `uc.js` and `gtm.js`. */
export const TRACKING_HOSTS = /^https:\/\/(consent\.cookiebot\.com|www\.googletagmanager\.com)\//;

/** Time a settings change may take to reach the website. */
const PROPAGATION_TIMEOUT_MS = 15_000;

/** What a stub read of the page when it ran. */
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
		/** Names of the recorded scripts, in the order they ran. */
		scriptOrder?: string[];
	}
}

const COOKIEBOT_STUB = `(function () {
	var script = document.currentScript;
	(window.scriptOrder = window.scriptOrder || []).push('cookiebot');
	(window.trackingLoads = window.trackingLoads || []).push({
		name: 'cookiebot',
		cbid: script && script.getAttribute('data-cbid'),
		nonce: !!(script && script.nonce),
	});
	window.Cookiebot = { renewCalls: 0, renew: function () { this.renewCalls += 1; } };
})();`;

const GTM_STUB = `(function () {
	(window.scriptOrder = window.scriptOrder || []).push('gtm');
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

function delay(milliseconds: number): Promise<void> {
	return new Promise((resolve) => {
		setTimeout(resolve, milliseconds);
	});
}

/**
 * Answers Cookiebot and Tag Manager with the stubs, after `latencyMs`, on
 * every load of `page`: no request reaches their servers. Resolves with the
 * array the requested URLs are added to.
 */
export async function stubTracking(page: Page, latencyMs = 0): Promise<string[]> {
	const requested: string[] = [];
	await page.route(TRACKING_HOSTS, async (route) => {
		const url = route.request().url();
		requested.push(url);
		await delay(latencyMs);
		await route.fulfill({
			contentType: 'text/javascript',
			body: url.startsWith('https://consent.cookiebot.com/') ? COOKIEBOT_STUB : GTM_STUB,
		});
	});
	return requested;
}

/**
 * The Cookiebot ID the website renders for `settings`: theirs when both IDs
 * are set, `null` otherwise. Directus stores no ID that fails its pattern.
 */
export function renderedCookiebotId(settings: SiteSettingsPatch): string | null {
	const gtmContainerId = settings.gtm_container_id?.trim() ?? '';
	const cookiebotId = settings.cookiebot_id?.trim() ?? '';
	return gtmContainerId === '' || cookiebotId === '' ? null : cookiebotId;
}

/** Waits until the website renders the tracking scripts with `cookiebotId`, or none without one. */
export async function waitForTracking(
	request: APIRequestContext,
	cookiebotId: string | null,
): Promise<void> {
	await expect
		.poll(
			async () => {
				const html = await (await request.get('/')).text();
				return /<script id="Cookiebot"[^>]* data-cbid="([^"]*)"/.exec(html)?.[1] ?? null;
			},
			{ timeout: PROPAGATION_TIMEOUT_MS, intervals: [250] },
		)
		.toBe(cookiebotId);
}
