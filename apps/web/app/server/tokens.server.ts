/**
 * Secret comparisons and the signed preview cookie.
 *
 * Tokens are compared in constant time: both values are hashed with SHA-256
 * first, so the comparison takes the same time whatever their lengths and
 * contents.
 */

import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

function digest(value: string): Buffer {
	return createHash('sha256').update(value, 'utf8').digest();
}

/** Constant-time equality of two secrets. */
export function secretsMatch(candidate: string, expected: string): boolean {
	return timingSafeEqual(digest(candidate), digest(expected));
}

/** Returns the token of an `Authorization: Bearer <token>` header, or `null`. */
export function bearerToken(header: string | null): string | null {
	if (header === null) {
		return null;
	}
	const match = /^Bearer[ ]+([^\s]+)[ ]*$/i.exec(header);
	return match?.[1] ?? null;
}

/** Fresh nonce of the Content-Security-Policy: 16 random bytes in base64. */
export function createNonce(): string {
	return randomBytes(16).toString('base64');
}

/** Name of the cookie that marks a browser in preview mode. */
export const PREVIEW_COOKIE = 'ja_preview';

/** Lifetime of the preview cookie, in seconds. */
export const PREVIEW_COOKIE_MAX_AGE = 3600;

function previewSignature(expiresAt: number, previewToken: string): string {
	return createHmac('sha256', previewToken).update(`preview:${expiresAt}`).digest('base64url');
}

/**
 * Value of the preview cookie: its expiry time (seconds since the epoch) and
 * an HMAC of it keyed with `PREVIEW_TOKEN`. The token itself never leaves the
 * server; rotating it invalidates every cookie.
 */
export function createPreviewCookieValue(previewToken: string, nowMs: number): string {
	const expiresAt = Math.floor(nowMs / 1000) + PREVIEW_COOKIE_MAX_AGE;
	return `${expiresAt}.${previewSignature(expiresAt, previewToken)}`;
}

/** True when `value` was signed with `previewToken` and has not expired. */
export function isValidPreviewCookie(value: string, previewToken: string, nowMs: number): boolean {
	const match = /^([0-9]{1,12})\.([A-Za-z0-9_-]{43})$/.exec(value);
	if (match === null) {
		return false;
	}
	const [, expiresText = '', signature = ''] = match;
	const expiresAt = Number(expiresText);
	const now = Math.floor(nowMs / 1000);
	if (expiresAt <= now || expiresAt > now + PREVIEW_COOKIE_MAX_AGE) {
		return false;
	}
	return secretsMatch(signature, previewSignature(expiresAt, previewToken));
}

/** `Set-Cookie` header of the preview cookie. */
export function previewSetCookie(value: string, secure: boolean): string {
	const attributes = [
		`${PREVIEW_COOKIE}=${value}`,
		'Path=/',
		`Max-Age=${PREVIEW_COOKIE_MAX_AGE}`,
		'HttpOnly',
		'SameSite=Lax',
	];
	if (secure) {
		attributes.push('Secure');
	}
	return attributes.join('; ');
}

/** Value of the cookie `name` in a `Cookie` request header, or `null`. */
export function readCookie(header: string | null, name: string): string | null {
	if (header === null) {
		return null;
	}
	for (const part of header.split(';')) {
		const separator = part.indexOf('=');
		if (separator !== -1 && part.slice(0, separator).trim() === name) {
			return part.slice(separator + 1).trim();
		}
	}
	return null;
}

/**
 * Path the preview entry point redirects to: the remainder of the preview URL
 * resolved on the website's own origin. Anything that would leave the origin
 * (`//host`, backslashes, dot segments that leave `//` behind) resolves to a
 * path on the website instead, so the redirect is never protocol-relative.
 */
export function previewRedirectPath(rest: string, search: string): string {
	const base = 'https://preview.invalid';
	const url = new URL(`/${rest.replace(/^[/\\]+/, '')}${search}`, base);
	if (url.origin !== base) {
		return '/';
	}
	return `${url.pathname.replace(/^\/+/, '/')}${url.search}`;
}
