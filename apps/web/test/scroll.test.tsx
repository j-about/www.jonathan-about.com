// @vitest-environment happy-dom

import { act, cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { BrowserRouter, useLocation } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import {
	createdByBrowser,
	keyHistoryEntries,
	keyHistoryEntry,
	useScrollRestoration,
} from '../app/lib/scroll.ts';

afterEach(() => {
	cleanup();
});

function stateKey(): unknown {
	const state: unknown = window.history.state;
	return typeof state === 'object' && state !== null ? Reflect.get(state, 'key') : undefined;
}

function LocationKey(): ReactNode {
	return <p data-testid="key">{useLocation().key}</p>;
}

describe('keyHistoryEntry', () => {
	it('gives an entry without a key one of its own, keeping its state and address', () => {
		window.history.replaceState({ usr: null, idx: 0 }, '', '/legal?page=2#terms');
		keyHistoryEntry();
		expect(window.history.state).toEqual({ usr: null, idx: 0, key: expect.any(String) });
		expect(stateKey()).toMatch(/^[0-9a-z]+$/);
		expect(`${window.location.pathname}${window.location.search}${window.location.hash}`).toBe(
			'/legal?page=2#terms',
		);
	});

	it('gives a fresh document a new key every time', () => {
		window.history.replaceState(null, '');
		keyHistoryEntry();
		const first = stateKey();
		window.history.replaceState(null, '');
		keyHistoryEntry();
		expect(stateKey()).not.toBe(first);
	});

	it('keeps the key an entry already has, across reloads', () => {
		window.history.replaceState({ key: 'abc12345', idx: 3 }, '');
		keyHistoryEntry();
		expect(window.history.state).toEqual({ key: 'abc12345', idx: 3 });
	});

	it('is the key React Router reads for the first location', () => {
		window.history.replaceState(null, '', '/skills');
		keyHistoryEntry();
		render(
			<BrowserRouter>
				<LocationKey />
			</BrowserRouter>,
		);
		expect(screen.getByTestId('key').textContent).toBe(stateKey());
		expect(screen.getByTestId('key').textContent).not.toBe('default');
	});
});

describe('keyHistoryEntries', () => {
	/** Shows `address` in an entry with `state`, as the browser does, and reports it with `popstate`. */
	function pop(state: unknown, address: string): void {
		window.history.replaceState(state, '', address);
		act(() => {
			window.dispatchEvent(new PopStateEvent('popstate', { state }));
		});
	}

	/** Creates an entry without state at `address`, as a fragment typed in the address bar does. */
	function typeFragment(address: string): void {
		window.history.pushState(null, '', address);
		act(() => {
			window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
		});
	}

	/** Renders the key of the location React Router shows; returns how to read it. */
	function renderLocationKey(): () => string {
		render(
			<BrowserRouter>
				<LocationKey />
			</BrowserRouter>,
		);
		return () => screen.getByTestId('key').textContent ?? '';
	}

	/** The state and key of the entry shown. */
	function shownEntry(shownKey: () => string): { readonly state: unknown; readonly key: string } {
		const state: unknown = window.history.state;
		return { state, key: shownKey() };
	}

	it('gives every entry the browser creates a key of its own, which React Router reads', () => {
		window.history.replaceState(null, '', '/legal');
		const stop = keyHistoryEntries();
		try {
			const shownKey = renderLocationKey();
			const keys = [shownKey()];
			const created = keys.map(createdByBrowser);
			for (const hash of ['#terms', '#privacy']) {
				typeFragment(`/legal${hash}`);
				const key = shownKey();
				keys.push(key);
				created.push(createdByBrowser(key));
			}
			expect(keys).not.toContain('default');
			expect(new Set(keys).size, 'a key per entry').toBe(keys.length);
			expect(keys.at(-1)).toBe(stateKey());
			expect(created, 'created by the browser, as each entry is shown').toEqual([
				false,
				true,
				true,
			]);
		} finally {
			stop();
		}
	});

	it('tells an entry the browser has just created from one it created before, reached again', () => {
		window.history.replaceState(null, '', '/legal');
		const stop = keyHistoryEntries();
		try {
			const shownKey = renderLocationKey();
			const first = shownEntry(shownKey);
			typeFragment('/legal#terms');
			const typed = shownEntry(shownKey);
			expect(typed.key, 'the typed entry has a key of its own').not.toBe(first.key);
			expect(createdByBrowser(typed.key), 'the typed entry, just created').toBe(true);
			pop(first.state, '/legal');
			expect(shownKey(), 'Back shows the first entry').toBe(first.key);
			expect(createdByBrowser(first.key), 'the first entry, after Back').toBe(false);
			expect(createdByBrowser(typed.key), 'the typed entry, after Back').toBe(false);
			pop(typed.state, '/legal#terms');
			expect(shownKey(), 'Forward shows the typed entry').toBe(typed.key);
			expect(createdByBrowser(typed.key), 'the typed entry, after Forward').toBe(false);
		} finally {
			stop();
		}
	});

	it('keeps the key of an entry reached again', () => {
		window.history.replaceState({ key: 'abc12345', idx: 3 }, '', '/legal');
		const stop = keyHistoryEntries();
		try {
			window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
			expect(window.history.state).toEqual({ key: 'abc12345', idx: 3 });
			expect(createdByBrowser('abc12345'), 'created by the browser').toBe(false);
		} finally {
			stop();
		}
	});
});

describe('useScrollRestoration', () => {
	function Restoration(): ReactNode {
		useScrollRestoration();
		return null;
	}

	it("turns the browser's own restoration off on the entry shown and on every entry the browser reports", () => {
		window.history.replaceState(null, '', '/legal');
		window.history.scrollRestoration = 'auto';
		render(
			<BrowserRouter>
				<Restoration />
			</BrowserRouter>,
		);
		expect(window.history.scrollRestoration, 'the entry shown').toBe('manual');
		window.history.pushState(null, '', '/legal#terms');
		expect(window.history.scrollRestoration, 'a new entry takes it from the entry shown').toBe(
			'manual',
		);
		// A fragment typed in the address bar: WebKit gives the entry it creates its own restoration.
		window.history.scrollRestoration = 'auto';
		act(() => {
			window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
		});
		expect(window.history.scrollRestoration, 'the entry the browser has created').toBe('manual');
	});
});
