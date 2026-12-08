import { describe, expect, it } from 'vitest';
import {
	bearerToken,
	createNonce,
	createPreviewCookieValue,
	isValidPreviewCookie,
	PREVIEW_COOKIE_MAX_AGE,
	previewRedirectPath,
	previewSetCookie,
	readCookie,
	secretsMatch,
} from '../app/server/tokens.server.ts';

const TOKEN = 'c'.repeat(64);
const OTHER_TOKEN = 'd'.repeat(64);
const NOW = Date.parse('2026-01-01T00:00:00Z');

describe('secretsMatch', () => {
	it('compares secrets of any length', () => {
		expect(secretsMatch(TOKEN, TOKEN)).toBe(true);
		expect(secretsMatch(OTHER_TOKEN, TOKEN)).toBe(false);
		expect(secretsMatch('', TOKEN)).toBe(false);
		expect(secretsMatch(`${TOKEN}0`, TOKEN)).toBe(false);
	});
});

describe('bearerToken', () => {
	it('reads the token of a Bearer authorization', () => {
		expect(bearerToken(`Bearer ${TOKEN}`)).toBe(TOKEN);
		expect(bearerToken(`bearer  ${TOKEN} `)).toBe(TOKEN);
		expect(bearerToken(`Basic ${TOKEN}`)).toBeNull();
		expect(bearerToken('Bearer a b')).toBeNull();
		expect(bearerToken(null)).toBeNull();
	});
});

describe('createNonce', () => {
	it('returns 16 random bytes in base64, different on every call', () => {
		const nonce = createNonce();
		expect(Buffer.from(nonce, 'base64')).toHaveLength(16);
		expect(createNonce()).not.toBe(nonce);
	});
});

describe('preview cookie', () => {
	it('never contains the preview token', () => {
		const value = createPreviewCookieValue(TOKEN, NOW);
		expect(value).not.toContain(TOKEN);
		expect(value).toMatch(/^[0-9]+\.[A-Za-z0-9_-]{43}$/);
	});

	it('is valid until it expires', () => {
		const value = createPreviewCookieValue(TOKEN, NOW);
		expect(isValidPreviewCookie(value, TOKEN, NOW)).toBe(true);
		expect(isValidPreviewCookie(value, TOKEN, NOW + (PREVIEW_COOKIE_MAX_AGE - 1) * 1000)).toBe(
			true,
		);
		expect(isValidPreviewCookie(value, TOKEN, NOW + PREVIEW_COOKIE_MAX_AGE * 1000)).toBe(false);
	});

	it('is invalid once the preview token changes', () => {
		const value = createPreviewCookieValue(TOKEN, NOW);
		expect(isValidPreviewCookie(value, OTHER_TOKEN, NOW)).toBe(false);
	});

	it('rejects forged and tampered values', () => {
		const value = createPreviewCookieValue(TOKEN, NOW);
		const [expires = '', signature = ''] = value.split('.');
		const later = String(Number(expires) + 60);
		expect(isValidPreviewCookie(`${later}.${signature}`, TOKEN, NOW)).toBe(false);
		expect(isValidPreviewCookie(TOKEN, TOKEN, NOW)).toBe(false);
		expect(isValidPreviewCookie('1', TOKEN, NOW)).toBe(false);
		const farFuture = Math.floor(NOW / 1000) + PREVIEW_COOKIE_MAX_AGE * 10;
		expect(isValidPreviewCookie(`${farFuture}.${signature}`, TOKEN, NOW)).toBe(false);
	});

	it('is set HttpOnly, SameSite=Lax, short-lived, and Secure over HTTPS', () => {
		expect(previewSetCookie('v', true)).toBe(
			`ja_preview=v; Path=/; Max-Age=${PREVIEW_COOKIE_MAX_AGE}; HttpOnly; SameSite=Lax; Secure`,
		);
		expect(previewSetCookie('v', false)).not.toContain('Secure');
	});

	it('is read from the Cookie header', () => {
		expect(readCookie('a=1; ja_preview=v.1; b=2', 'ja_preview')).toBe('v.1');
		expect(readCookie('xja_preview=v', 'ja_preview')).toBeNull();
		expect(readCookie(null, 'ja_preview')).toBeNull();
	});
});

describe('previewRedirectPath', () => {
	it('redirects to a path of the website', () => {
		expect(previewRedirectPath('projects/alpha', '')).toBe('/projects/alpha');
		expect(previewRedirectPath('', '?a=1')).toBe('/?a=1');
	});

	it('never redirects to another origin', () => {
		for (const rest of [
			'//evil.example',
			'/\\evil.example',
			'\\\\evil.example',
			'../..//evil.example',
		]) {
			const path = previewRedirectPath(rest, '');
			expect(path.startsWith('/')).toBe(true);
			expect(path.startsWith('//')).toBe(false);
			expect(new URL(path, 'https://site.example').origin).toBe('https://site.example');
		}
	});
});
