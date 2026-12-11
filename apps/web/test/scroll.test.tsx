// @vitest-environment happy-dom

import { act, cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { BrowserRouter, useLocation } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { keyHistoryEntries, keyHistoryEntry } from '../app/lib/scroll.ts';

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
	it('gives every entry the browser creates a key of its own, which React Router reads', () => {
		window.history.replaceState(null, '', '/legal');
		const stop = keyHistoryEntries();
		try {
			render(
				<BrowserRouter>
					<LocationKey />
				</BrowserRouter>,
			);
			const keys = [screen.getByTestId('key').textContent];
			for (const hash of ['#terms', '#privacy']) {
				// A fragment typed in the address bar: an entry without state, which the browser reports.
				window.history.pushState(null, '', `/legal${hash}`);
				act(() => {
					window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
				});
				keys.push(screen.getByTestId('key').textContent);
			}
			expect(keys).not.toContain('default');
			expect(new Set(keys).size, 'a key per entry').toBe(keys.length);
			expect(keys.at(-1)).toBe(stateKey());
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
		} finally {
			stop();
		}
	});
});
