// @vitest-environment happy-dom

import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { BrowserRouter, useLocation } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { keyHistoryEntry } from '../app/lib/scroll.ts';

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
