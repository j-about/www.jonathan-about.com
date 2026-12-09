// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	fontFaceLoader,
	type LoadableFace,
	lowPriorityModulePreloader,
} from '../app/lib/intro-host.ts';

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

describe('fontFaceLoader', () => {
	interface FakeFace extends LoadableFace {
		status: FontFaceLoadStatus;
		readonly loads: number;
	}

	/** A face of a `FontFaceSet` whose load resolves, or rejects when `fails`. */
	function face(family: string, status: FontFaceLoadStatus, fails = false): FakeFace {
		let loads = 0;
		return {
			family,
			status,
			get loads() {
				return loads;
			},
			load() {
				loads += 1;
				this.status = 'loading';
				return fails ? Promise.reject(new Error('NetworkError')) : Promise.resolve(this);
			},
		};
	}

	it('starts loading the unloaded faces of the families, quoted or not', () => {
		const rain = face('BIZ UDGothic', 'unloaded');
		const trace = face('"Kosugi Maru"', 'unloaded');
		const terminal = face('Courier Prime', 'unloaded');
		fontFaceLoader([terminal, rain, trace])(['BIZ UDGothic', 'Kosugi Maru']);
		expect([terminal.loads, rain.loads, trace.loads]).toEqual([0, 1, 1]);
	});

	it('leaves the faces that are loading, loaded or failed', () => {
		const faces = (['loading', 'loaded', 'error'] as const).map((status) =>
			face('BIZ UDGothic', status),
		);
		const load = fontFaceLoader(faces);
		load(['BIZ UDGothic']);
		const unloaded = face('BIZ UDGothic', 'unloaded');
		const loadTwice = fontFaceLoader([unloaded]);
		loadTwice(['BIZ UDGothic']);
		loadTwice(['BIZ UDGothic']);
		expect(faces.map((each) => each.loads)).toEqual([0, 0, 0]);
		expect(unloaded.loads).toBe(1);
	});

	it('handles a face that fails to load', async () => {
		const unhandled = vi.fn();
		process.on('unhandledRejection', unhandled);
		try {
			const failing = face('Kosugi Maru', 'unloaded', true);
			fontFaceLoader([failing])(['Kosugi Maru']);
			await new Promise((resolve) => setTimeout(resolve, 0));
			expect(failing.loads).toBe(1);
			expect(unhandled).not.toHaveBeenCalled();
		} finally {
			process.off('unhandledRejection', unhandled);
		}
	});
});
