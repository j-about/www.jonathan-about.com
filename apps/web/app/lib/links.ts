/**
 * Validation of the URLs that content stored in Directus links to.
 *
 * Content is untrusted: a link is rendered only when its URL uses a scheme the
 * field allows and parses cleanly. Everything else (`javascript:`, `data:`,
 * protocol-relative URLs, site paths with `.` or `..` segments, credentials,
 * control characters) is rejected.
 */

export type LinkScheme = 'https' | 'tel' | 'mailto';

export type LinkKind = 'external' | 'tel' | 'mailto' | 'internal';

export interface SafeLink {
	/** Normalised URL, safe to use as `href`. */
	readonly href: string;
	/** `external` for `https:` URLs; `internal` for paths and fragments of the website. */
	readonly kind: LinkKind;
}

export interface LinkPolicy {
	readonly schemes: readonly LinkScheme[];
	/** Accepts site paths (`/contact`) and fragments (`#privacy-policy`). */
	readonly allowInternal: boolean;
}

/** E.164 phone number, as the `contact_links.url` validation of the content model. */
const TEL = /^tel:\+[1-9][0-9]{6,14}$/;
/** E-mail address, as the `contact_links.url` validation of the content model. */
const MAILTO = /^mailto:[^\s@?#/]+@[^\s@?#/]+\.[^\s@?#/]+$/;
/** Characters that never appear in a clean URL: whitespace, controls, backslashes, angle brackets. */
const UNSAFE_CHARACTERS = /[\s\p{Cc}\\<>"`]/u;
/**
 * A `.` or `..` segment of a path, also percent-encoded. The browser resolves
 * it away, which can turn a site path into a protocol-relative URL
 * (`/.//host` becomes `//host`).
 */
const DOT_SEGMENT = /(?:^|\/)(?:\.|%2e){1,2}(?:\/|$)/i;

function httpsLink(value: string): SafeLink | null {
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		return null;
	}
	if (
		url.protocol !== 'https:' ||
		url.hostname === '' ||
		url.username !== '' ||
		url.password !== ''
	) {
		return null;
	}
	return { href: url.href, kind: 'external' };
}

function internalLink(value: string): SafeLink | null {
	if (value.startsWith('#')) {
		return /^#[A-Za-z0-9_-]+$/.test(value) ? { href: value, kind: 'internal' } : null;
	}
	const [path = ''] = value.split(/[?#]/, 1);
	if (!path.startsWith('/') || path.startsWith('//') || DOT_SEGMENT.test(path)) {
		return null;
	}
	const base = 'https://internal.invalid';
	let url: URL;
	try {
		url = new URL(value, base);
	} catch {
		return null;
	}
	if (url.origin !== base || url.pathname.startsWith('//')) {
		return null;
	}
	return { href: `${url.pathname}${url.search}${url.hash}`, kind: 'internal' };
}

/** Returns the link when `value` is allowed by `policy`, `null` otherwise. */
export function toSafeLink(value: string, policy: LinkPolicy): SafeLink | null {
	const candidate = value.trim();
	if (candidate === '' || UNSAFE_CHARACTERS.test(candidate)) {
		return null;
	}
	const lower = candidate.toLowerCase();
	if (lower.startsWith('https:')) {
		return policy.schemes.includes('https') ? httpsLink(candidate) : null;
	}
	if (lower.startsWith('tel:')) {
		return policy.schemes.includes('tel') && TEL.test(candidate)
			? { href: candidate, kind: 'tel' }
			: null;
	}
	if (lower.startsWith('mailto:')) {
		return policy.schemes.includes('mailto') && MAILTO.test(candidate)
			? { href: candidate, kind: 'mailto' }
			: null;
	}
	return policy.allowInternal ? internalLink(candidate) : null;
}

/**
 * Address of a link as the terminal prints it: the e-mail address or phone
 * number without its scheme, a web address without `https://` and without a
 * final slash.
 */
export function displayAddress(link: SafeLink): string {
	switch (link.kind) {
		case 'mailto':
			return link.href.slice('mailto:'.length);
		case 'tel':
			return link.href.slice('tel:'.length);
		case 'external':
			return link.href.replace(/^https:\/\//, '').replace(/\/$/, '');
		case 'internal':
			return link.href;
	}
}

/** Link policies of the content model's URL fields. */
export const LINK_POLICIES = {
	/** `contact_links.url`. */
	contact: { schemes: ['https', 'tel', 'mailto'], allowInternal: false },
	/** `projects.website_url`. */
	website: { schemes: ['https'], allowInternal: false },
	/** Links inside Markdown fields. */
	markdown: { schemes: ['https', 'tel', 'mailto'], allowInternal: true },
} as const satisfies Record<string, LinkPolicy>;

/** `projects.github_url` must point to GitHub. */
export function toGithubLink(value: string): SafeLink | null {
	const link = toSafeLink(value, LINK_POLICIES.website);
	if (link === null) {
		return null;
	}
	return new URL(link.href).hostname === 'github.com' ? link : null;
}
