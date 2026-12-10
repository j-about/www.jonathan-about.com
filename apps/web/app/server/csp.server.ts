/**
 * Content-Security-Policy of the website.
 *
 * Scripts run only with the per-request nonce; `'strict-dynamic'` extends
 * that trust to the scripts a nonced script loads (the chunks the bootstrap
 * module imports, Cookiebot, Google Tag Manager and the tags it loads).
 * `https:` and `'unsafe-inline'` in `script-src` are ignored by browsers that
 * support nonces and only keep the policy working in older ones.
 *
 * The third-party origins below are those the vendors document; they are
 * listed with their sources in `docs/security.md`. Jonathan adds further
 * HTTPS origins in `site_settings.csp_extra_origins`, which go into
 * `connect-src`, `img-src` and `frame-src`.
 *
 * `img-src` has no `data:` source, except in preview mode, where the
 * Directus Visual Editor draws the icons of its buttons as `data:` SVG
 * images. `font-src` allows `data:` for Tag Manager's preview mode.
 */

import { GOOGLE_DOMAINS } from './google-domains.server.ts';

/** Cookiebot ("Cookiebot and Content Security Policy"), `.com` and EU (`.eu`) CDNs. */
export const COOKIEBOT_SOURCES = {
	connect: [
		'https://consent.cookiebot.com',
		'https://consentcdn.cookiebot.com',
		'https://consent.cookiebot.eu',
		'https://consentcdn.cookiebot.eu',
	],
	frame: ['https://consentcdn.cookiebot.com', 'https://consentcdn.cookiebot.eu'],
	img: ['https://imgsct.cookiebot.com', 'https://imgsct.cookiebot.eu'],
} as const;

/**
 * `https://*.google.<TLD>` of Google's guide: one source per country domain of
 * Google, `google.com` first, since a host source takes `*` only as its
 * leftmost label.
 */
const GOOGLE_COUNTRY_SOURCES = GOOGLE_DOMAINS.map((domain) => `https://*.${domain}`);

/**
 * Google Tag Manager and Google Analytics 4 ("Use Tag Manager with a Content
 * Security Policy", Google Tag Platform), in the guide's order.
 */
export const GOOGLE_TAG_SOURCES = {
	connect: [
		'https://www.googletagmanager.com',
		'https://*.google-analytics.com',
		...GOOGLE_COUNTRY_SOURCES,
		'https://*.g.doubleclick.net',
		'https://pagead2.googlesyndication.com',
	],
	img: [
		'https://www.googletagmanager.com',
		'https://*.google-analytics.com',
		...GOOGLE_COUNTRY_SOURCES,
		'https://*.g.doubleclick.net',
	],
	frame: ['https://www.googletagmanager.com'],
} as const;

/** Tag Manager preview mode (same Google guide). */
export const GOOGLE_TAG_PREVIEW_SOURCES = {
	style: [
		'https://www.googletagmanager.com',
		'https://tagmanager.google.com',
		'https://fonts.googleapis.com',
	],
	img: ['https://ssl.gstatic.com', 'https://www.gstatic.com'],
	font: ['https://fonts.gstatic.com', 'data:'],
} as const;

/** The Directus Visual Editor's overlay (`@directus/visual-editing`), in preview mode. */
export const VISUAL_EDITING_SOURCES = {
	img: ['data:'],
} as const;

export interface ContentSecurityPolicyOptions {
	/** Per-request nonce, base64. */
	readonly nonce: string;
	/** Origin of the Directus Studio, the only origin allowed to frame the website. */
	readonly frameAncestor: string;
	/** Validated HTTPS origins from `site_settings.csp_extra_origins`. */
	readonly extraOrigins: readonly string[];
	/** Adds `upgrade-insecure-requests` (the site is served over HTTPS). */
	readonly upgradeInsecureRequests: boolean;
	/** Development server: allows `eval`, which React uses for its development warnings. */
	readonly development: boolean;
	/** Preview mode: allows the `data:` images of the Visual Editor's overlay. */
	readonly visualEditing: boolean;
}

function unique(sources: readonly string[]): string[] {
	return [...new Set(sources)];
}

/** Policy of HTML documents. */
export function buildDocumentPolicy(options: ContentSecurityPolicyOptions): string {
	const directives: [string, readonly string[]][] = [
		['default-src', ["'self'"]],
		[
			'script-src',
			[
				`'nonce-${options.nonce}'`,
				"'strict-dynamic'",
				'https:',
				"'unsafe-inline'",
				...(options.development ? ["'unsafe-eval'"] : []),
			],
		],
		['style-src', ["'self'", "'unsafe-inline'", ...GOOGLE_TAG_PREVIEW_SOURCES.style]],
		[
			'img-src',
			[
				"'self'",
				...COOKIEBOT_SOURCES.img,
				...GOOGLE_TAG_SOURCES.img,
				...GOOGLE_TAG_PREVIEW_SOURCES.img,
				...options.extraOrigins,
				...(options.visualEditing ? VISUAL_EDITING_SOURCES.img : []),
			],
		],
		['font-src', ["'self'", ...GOOGLE_TAG_PREVIEW_SOURCES.font]],
		[
			'connect-src',
			[
				"'self'",
				...COOKIEBOT_SOURCES.connect,
				...GOOGLE_TAG_SOURCES.connect,
				...options.extraOrigins,
			],
		],
		[
			'frame-src',
			["'self'", ...COOKIEBOT_SOURCES.frame, ...GOOGLE_TAG_SOURCES.frame, ...options.extraOrigins],
		],
		['frame-ancestors', [options.frameAncestor]],
		['form-action', ["'self'"]],
		['base-uri', ["'none'"]],
		['object-src', ["'none'"]],
	];
	const parts = directives.map(([name, sources]) => `${name} ${unique(sources).join(' ')}`);
	if (options.upgradeInsecureRequests) {
		parts.push('upgrade-insecure-requests');
	}
	return parts.join('; ');
}

/** Policy of every response that is not an HTML document (files, data, feeds). */
export const NON_DOCUMENT_POLICY =
	"default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

/**
 * Parses `site_settings.csp_extra_origins`: one HTTPS origin per line. Lines
 * that are not an HTTPS origin without path, query or wildcard are rejected
 * and counted, so that a typing mistake never widens the policy.
 */
export function parseExtraOrigins(text: string | null): {
	readonly origins: readonly string[];
	readonly rejected: number;
} {
	if (text === null) {
		return { origins: [], rejected: 0 };
	}
	const origins: string[] = [];
	let rejected = 0;
	for (const line of text.split(/\r?\n/)) {
		const candidate = line.trim();
		if (candidate === '') {
			continue;
		}
		const origin = httpsOrigin(candidate);
		if (origin === null) {
			rejected += 1;
		} else if (!origins.includes(origin)) {
			origins.push(origin);
		}
	}
	return { origins, rejected };
}

function httpsOrigin(value: string): string | null {
	if (!/^https:\/\/[A-Za-z0-9.-]+(:[0-9]{1,5})?\/?$/.test(value)) {
		return null;
	}
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		return null;
	}
	if (url.protocol !== 'https:' || url.hostname === '' || !url.hostname.includes('.')) {
		return null;
	}
	return url.origin;
}
