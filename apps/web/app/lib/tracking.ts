/**
 * Consent and analytics: Cookiebot, Google Consent Mode v2 and Google Tag
 * Manager.
 *
 * When `site_settings` holds both a Google Tag Manager container ID and a
 * Cookiebot ID, the document's `<head>` carries one nonced inline script,
 * `TRACKING_SCRIPT`, with the two IDs in data attributes. In this order, it:
 *
 * 1. sets the Consent Mode v2 defaults to denied (`ad_storage`,
 *    `analytics_storage`, `ad_user_data`, `ad_personalization`) in the data
 *    layer, before any tag can read it;
 * 2. inserts the Cookiebot script (`uc.js`), the first script to load;
 * 3. inserts the Google Tag Manager script (`gtm.js`).
 *
 * Both inserted scripts have `async = false`, so the browser runs them in
 * insertion order: Cookiebot always runs before Tag Manager, and updates the
 * consent state when the visitor decides. The Content-Security-Policy trusts
 * them through `'strict-dynamic'`; the nonce is also set on them so that
 * Tag Manager passes it on to the custom HTML tags it injects.
 *
 * Without both IDs nothing is rendered: neither script loads and the cookie
 * settings button is hidden.
 */

/** Script URL of Cookiebot. */
export const COOKIEBOT_SCRIPT_URL = 'https://consent.cookiebot.com/uc.js';

/** Script URL of Google Tag Manager, without the container ID. */
export const GTM_SCRIPT_URL = 'https://www.googletagmanager.com/gtm.js';

/**
 * Inline script of `<head>`, a constant of the application. The IDs come from
 * the `data-cookiebot-id` and `data-gtm-id` attributes of the script element.
 */
export const TRACKING_SCRIPT = `(function(){var s=document.currentScript,w=window,d=document,n=s.nonce;w.dataLayer=w.dataLayer||[];function gtag(){w.dataLayer.push(arguments)}gtag("consent","default",{ad_storage:"denied",analytics_storage:"denied",ad_user_data:"denied",ad_personalization:"denied",wait_for_update:500});gtag("set","ads_data_redaction",true);function add(src,id){var e=d.createElement("script");e.src=src;e.async=false;if(id)e.id=id;if(n)e.setAttribute("nonce",n);return e}var c=add("${COOKIEBOT_SCRIPT_URL}","Cookiebot");c.setAttribute("data-cbid",s.getAttribute("data-cookiebot-id"));d.head.appendChild(c);w.dataLayer.push({"gtm.start":Date.now(),event:"gtm.js"});d.head.appendChild(add("${GTM_SCRIPT_URL}?id="+encodeURIComponent(s.getAttribute("data-gtm-id"))))})();`;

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
