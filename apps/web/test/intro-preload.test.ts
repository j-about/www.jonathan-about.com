// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from 'vitest';
import { lowPriorityModulePreloader } from '../app/lib/intro-host.ts';

afterEach(() => {
	document.head.replaceChildren();
});

function modulePreloads(): HTMLLinkElement[] {
	return Array.from(document.head.querySelectorAll<HTMLLinkElement>('link[rel="modulepreload"]'));
}

describe('lowPriorityModulePreloader', () => {
	it('adds a low-priority module preload with the nonce of the document for each path', () => {
		const meta = document.createElement('meta');
		meta.setAttribute('property', 'csp-nonce');
		meta.setAttribute('nonce', 'abc123');
		document.head.append(meta);
		lowPriorityModulePreloader(document)(['/assets/intro.js', '/assets/three.js']);
		expect(
			modulePreloads().map((link) => ({
				href: link.getAttribute('href'),
				fetchpriority: link.getAttribute('fetchpriority'),
				crossorigin: link.getAttribute('crossorigin'),
				nonce: link.getAttribute('nonce'),
			})),
		).toEqual(
			['/assets/intro.js', '/assets/three.js'].map((path) => ({
				href: new URL(path, document.baseURI).href,
				fetchpriority: 'low',
				crossorigin: '',
				nonce: 'abc123',
			})),
		);
	});

	it('skips paths a link of the document already references, and repeated paths', () => {
		const existing = document.createElement('link');
		existing.rel = 'modulepreload';
		existing.href = '/assets/three.js';
		document.head.append(existing);
		const preload = lowPriorityModulePreloader(document);
		preload(['/assets/intro.js', '/assets/three.js', '/assets/intro.js']);
		preload(['/assets/intro.js']);
		expect(modulePreloads().map((link) => new URL(link.href).pathname)).toEqual([
			'/assets/three.js',
			'/assets/intro.js',
		]);
		expect(modulePreloads()[1]?.hasAttribute('nonce')).toBe(false);
	});
});
