import { describe, expect, it } from 'vitest';
import { displayAddress, LINK_POLICIES, toGithubLink, toSafeLink } from '../app/lib/links.ts';

describe('toSafeLink', () => {
	it('accepts https, tel and mailto URLs for contact links', () => {
		expect(toSafeLink('https://www.linkedin.com/in/someone', LINK_POLICIES.contact)).toEqual({
			href: 'https://www.linkedin.com/in/someone',
			kind: 'external',
		});
		expect(toSafeLink('tel:+33123456789', LINK_POLICIES.contact)).toEqual({
			href: 'tel:+33123456789',
			kind: 'tel',
		});
		expect(toSafeLink('  mailto:contact@example.com ', LINK_POLICIES.contact)).toEqual({
			href: 'mailto:contact@example.com',
			kind: 'mailto',
		});
	});

	it.each([
		'javascript:alert(1)',
		'JaVaScRiPt:alert(1)',
		'data:text/html,<script>alert(1)</script>',
		'vbscript:msgbox',
		'http://example.com',
		'//example.com',
		'https://user:password@example.com',
		'https://exa mple.com',
		'https://example.com/\u0000',
		'https:\\\\example.com',
		'tel:0123',
		'tel:+33 1 23 45 67 89',
		'mailto:someone',
		'mailto:a@example.com?subject=x',
		'',
	])('rejects %j', (value) => {
		expect(toSafeLink(value, LINK_POLICIES.contact)).toBeNull();
	});

	it('accepts only https for website links', () => {
		expect(toSafeLink('mailto:a@example.com', LINK_POLICIES.website)).toBeNull();
		expect(toSafeLink('https://example.com', LINK_POLICIES.website)?.href).toBe(
			'https://example.com/',
		);
	});

	it('accepts site paths and fragments in Markdown only', () => {
		expect(toSafeLink('/contact', LINK_POLICIES.markdown)).toEqual({
			href: '/contact',
			kind: 'internal',
		});
		expect(toSafeLink('#privacy-policy', LINK_POLICIES.markdown)).toEqual({
			href: '#privacy-policy',
			kind: 'internal',
		});
		expect(toSafeLink('/contact', LINK_POLICIES.contact)).toBeNull();
		expect(toSafeLink('#a b', LINK_POLICIES.markdown)).toBeNull();
		expect(toSafeLink('/\\evil.example', LINK_POLICIES.markdown)).toBeNull();
		expect(toSafeLink('relative/path', LINK_POLICIES.markdown)).toBeNull();
	});
});

describe('toGithubLink', () => {
	it('accepts GitHub URLs only', () => {
		expect(toGithubLink('https://github.com/j-about/site')?.href).toBe(
			'https://github.com/j-about/site',
		);
		expect(toGithubLink('https://gitlab.com/j-about/site')).toBeNull();
		expect(toGithubLink('https://github.com.evil.example/x')).toBeNull();
	});
});

describe('displayAddress', () => {
	it('prints addresses without their scheme', () => {
		expect(displayAddress({ href: 'mailto:a@example.com', kind: 'mailto' })).toBe('a@example.com');
		expect(displayAddress({ href: 'tel:+33123456789', kind: 'tel' })).toBe('+33123456789');
		expect(displayAddress({ href: 'https://github.com/j-about/', kind: 'external' })).toBe(
			'github.com/j-about',
		);
		expect(displayAddress({ href: '/contact', kind: 'internal' })).toBe('/contact');
	});
});
