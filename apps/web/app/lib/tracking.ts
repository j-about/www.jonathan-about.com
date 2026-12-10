/**
 * Consent and analytics: Cookiebot, Google Consent Mode v2 and Google Tag
 * Manager.
 *
 * When `site_settings` holds both a Google Tag Manager container ID and a
 * Cookiebot ID, `<head>` carries three scripts, rendered by
 * `app/components/TrackingScripts.tsx` before any other script that runs,
 * all with the response's nonce:
 *
 * 1. `CONSENT_DEFAULTS_SCRIPT`, inline: sets the Consent Mode v2 defaults to
 *    denied (`ad_storage`, `analytics_storage`, `ad_user_data`,
 *    `ad_personalization`) in the data layer, before any tag can read it;
 * 2. Cookiebot's `uc.js`, as Cookiebot's installation instructions give it:
 *    `<script id="Cookiebot" src="…/uc.js" data-cbid="…">`, without `async`
 *    or `defer`. The parser waits for it, so it runs before the parser
 *    reaches anything after it, the client entry at the end of `<body>`
 *    included, whatever its latency;
 * 3. `TAG_MANAGER_SCRIPT`, inline: Google's Tag Manager snippet, which
 *    inserts `gtm.js` with the container ID of its `data-gtm-id` attribute
 *    once Cookiebot has run.
 *
 * Cookiebot updates the consent state when the visitor decides, then pushes
 * the `cookie_consent_update` event to the data layer. Tag Manager loads
 * before that decision; a tag of the container waits for consent only when
 * the container makes it require additional consent for its consent types
 * and fire on that event (`DEPLOYMENT.md`, manual step 4). The
 * Content-Security-Policy trusts `uc.js` through its nonce and the scripts
 * that Cookiebot and Tag Manager insert through `'strict-dynamic'`; the Tag
 * Manager snippet also sets the nonce on `gtm.js`, so that Tag Manager passes
 * it on to the custom HTML tags it injects.
 *
 * Without both IDs nothing is rendered: neither script loads and the cookie
 * settings button is hidden.
 */

/** Script URL of Cookiebot. */
export const COOKIEBOT_SCRIPT_URL = 'https://consent.cookiebot.com/uc.js';

/** `id` of Cookiebot's script element, which Cookiebot reads its settings from. */
export const COOKIEBOT_SCRIPT_ID = 'Cookiebot';

/** Script URL of Google Tag Manager, without the container ID. */
export const GTM_SCRIPT_URL = 'https://www.googletagmanager.com/gtm.js';

/** Inline script that sets the Consent Mode v2 defaults; a constant of the application. */
export const CONSENT_DEFAULTS_SCRIPT = `(function(){var w=window;w.dataLayer=w.dataLayer||[];function gtag(){w.dataLayer.push(arguments)}gtag("consent","default",{ad_storage:"denied",analytics_storage:"denied",ad_user_data:"denied",ad_personalization:"denied",wait_for_update:500});gtag("set","ads_data_redaction",true)})();`;

/**
 * Inline script that loads Google Tag Manager; a constant of the
 * application. The container ID comes from the `data-gtm-id` attribute of
 * the script element.
 */
export const TAG_MANAGER_SCRIPT = `(function(){var s=document.currentScript,w=window,d=document,e=d.createElement("script");w.dataLayer=w.dataLayer||[];w.dataLayer.push({"gtm.start":Date.now(),event:"gtm.js"});e.async=true;e.src="${GTM_SCRIPT_URL}?id="+encodeURIComponent(s.getAttribute("data-gtm-id"));if(s.nonce)e.setAttribute("nonce",s.nonce);d.head.appendChild(e)})();`;

/** The part of Cookiebot's browser API the website calls. */
interface CookiebotApi {
	renew(): void;
}

declare global {
	interface Window {
		Cookiebot?: CookiebotApi;
	}
}

/** Opens Cookiebot's consent dialog; false when Cookiebot has not loaded. */
export function openCookieSettings(): boolean {
	const cookiebot = window.Cookiebot;
	if (cookiebot === undefined || typeof cookiebot.renew !== 'function') {
		return false;
	}
	cookiebot.renew();
	return true;
}
