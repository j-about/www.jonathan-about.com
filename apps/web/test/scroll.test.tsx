// @vitest-environment happy-dom

import { act, cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { BrowserRouter, type NavigateFunction, useLocation, useNavigate } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import {
	createdByBrowser,
	keyHistoryEntries,
	keyHistoryEntry,
	SCROLL_STORAGE_KEY,
	useScrollRestoration,
} from '../app/lib/scroll.ts';

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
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

	/** A change of the entry shown, as the Navigation API reports it. */
	class EntryChange extends Event {
		readonly navigationType: NavigationType;
		readonly from: { readonly url: string };

		constructor(navigationType: NavigationType, from: string) {
			super('currententrychange');
			this.navigationType = navigationType;
			this.from = { url: from };
		}
	}

	/** The Navigation API of a browser, as far as `keyHistoryEntries` reads it. */
	class Navigation extends EventTarget {
		get currentEntry(): { readonly url: string } {
			return { url: window.location.href };
		}
	}

	/**
	 * Runs `test` in a window with the Navigation API, which reports every change of the entry
	 * shown, as `history.pushState` and `history.replaceState` make them.
	 */
	function withNavigation(test: () => void): void {
		const navigation = new Navigation();
		const history = window.history;
		const pushState = history.pushState.bind(history);
		const replaceState = history.replaceState.bind(history);
		vi.spyOn(history, 'pushState').mockImplementation((state, unused, url) => {
			const from = window.location.href;
			pushState(state, unused, url);
			navigation.dispatchEvent(new EntryChange('push', from));
		});
		vi.spyOn(history, 'replaceState').mockImplementation((state, unused, url) => {
			const from = window.location.href;
			replaceState(state, unused, url);
			navigation.dispatchEvent(new EntryChange('replace', from));
		});
		Object.defineProperty(window, 'navigation', { value: navigation, configurable: true });
		try {
			test();
		} finally {
			Reflect.deleteProperty(window, 'navigation');
		}
	}

	/**
	 * Counts the `popstate` events that the window receives from now on, until the test ends;
	 * returns how to read the count.
	 */
	function countPops(): () => number {
		let pops = 0;
		const onPop = (): void => {
			pops += 1;
		};
		window.addEventListener('popstate', onPop);
		onTestFinished(() => {
			window.removeEventListener('popstate', onPop);
		});
		return () => pops;
	}

	/** Runs the tasks due now, as the browser does once it is done with a navigation. */
	function runDueTasks(): void {
		act(() => {
			vi.advanceTimersByTime(0);
		});
	}

	it('reports an entry that Firefox replaces without popstate, at the address shown with a fragment, as a new entry the browser created', () => {
		window.history.replaceState(null, '', '/legal');
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		withNavigation(() => {
			const stop = keyHistoryEntries();
			try {
				const shownKey = renderLocationKey();
				typeFragment('/legal#terms');
				const typed = shownEntry(shownKey);
				const entries = window.history.length;
				const pops = countPops();
				// The address shown, typed again: Firefox replaces the entry with one without state.
				window.history.replaceState(null, '', '/legal#terms');
				expect(shownKey(), 'until the browser is done with the navigation').toBe(typed.key);
				expect(pops(), 'until the browser is done with the navigation').toBe(0);
				runDueTasks();
				const replaced = shownEntry(shownKey);
				expect(pops(), 'reported once').toBe(1);
				expect(replaced.key, 'a new location').not.toBe(typed.key);
				expect(replaced.key, 'the key the entry has').toBe(stateKey());
				expect(createdByBrowser(replaced.key), 'the entry, just created').toBe(true);
				expect(`${window.location.pathname}${window.location.hash}`).toBe('/legal#terms');
				expect(window.history.length, 'no entry added').toBe(entries);
				runDueTasks();
				expect(pops(), 'reported once only').toBe(1);

				typeFragment('/legal#privacy');
				pop(replaced.state, '/legal#terms');
				expect(shownKey(), 'Back shows the entry by its key').toBe(replaced.key);
				expect(createdByBrowser(replaced.key), 'the entry, after Back').toBe(false);
			} finally {
				stop();
				vi.useRealTimers();
			}
		});
	});

	it('leaves an entry that the browser replaces and reports with popstate itself to that report', () => {
		window.history.replaceState(null, '', '/legal');
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		withNavigation(() => {
			const stop = keyHistoryEntries();
			try {
				const shownKey = renderLocationKey();
				typeFragment('/legal#terms');
				const typed = shownEntry(shownKey);
				const pops = countPops();
				// A browser that puts a new entry without state in place of the one shown and reports
				// it with popstate itself, before the queued report runs.
				window.history.replaceState(null, '', '/legal#terms');
				act(() => {
					window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
				});
				const replaced = shownEntry(shownKey);
				expect(replaced.key, 'a new location').not.toBe(typed.key);
				expect(createdByBrowser(replaced.key), 'the entry, just created').toBe(true);
				runDueTasks();
				expect(pops(), 'the browser reports it, once').toBe(1);
				expect(shownKey(), 'the location shown').toBe(replaced.key);
			} finally {
				stop();
				vi.useRealTimers();
			}
		});
	});

	it("leaves the pager's replacements, which keep the key of the entry shown, an entry at another address or without a fragment, and a new entry to popstate", () => {
		window.history.replaceState(null, '', '/legal#terms');
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		withNavigation(() => {
			const stop = keyHistoryEntries();
			const pops = countPops();
			try {
				const state: unknown = window.history.state;
				window.history.replaceState(state, '', '/legal?page=2#terms');
				window.history.replaceState(state, '', '/legal?page=2#terms');
				expect(window.history.state, 'the pager keeps the key of the entry shown').toBe(state);
				window.history.replaceState(null, '', '/legal#privacy');
				expect(window.history.state, 'replaced at another address').toBeNull();
				keyHistoryEntry();
				window.history.replaceState(window.history.state, '', '/legal');
				window.history.replaceState(null, '', '/legal');
				expect(window.history.state, 'replaced at an address without a fragment').toBeNull();
				keyHistoryEntry();
				window.history.pushState(null, '', '/legal#terms');
				expect(window.history.state, 'a new entry, before popstate reports it').toBeNull();
				window.history.pushState(null, '', '/legal#terms');
				expect(
					window.history.state,
					'a new entry at the address shown, before popstate reports it',
				).toBeNull();
				runDueTasks();
				expect(pops(), 'none reported').toBe(0);
			} finally {
				stop();
				vi.useRealTimers();
			}
		});
	});

	it("leaves the router's replacements, which give the entry a new key, to the router: a link to the address shown, with its fragment", () => {
		window.history.replaceState(null, '', '/legal#terms');
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		withNavigation(() => {
			const stop = keyHistoryEntries();
			try {
				let navigate: NavigateFunction | null = null;
				function Navigator(): ReactNode {
					navigate = useNavigate();
					return <LocationKey />;
				}
				render(
					<BrowserRouter>
						<Navigator />
					</BrowserRouter>,
				);
				const shownKey = (): string => screen.getByTestId('key').textContent ?? '';
				const shown = stateKey();
				const entries = window.history.length;
				const pops = countPops();
				// A link of the contents to the address shown, as `useFragmentLinks` follows it.
				act(() => {
					void navigate?.({ pathname: '/legal', search: '', hash: '#terms' }, { replace: true });
				});
				const replaced = stateKey();
				expect(typeof replaced, 'the entry has a key').toBe('string');
				expect(replaced, 'a new key, not the key of the entry shown').not.toBe(shown);
				expect(shownKey(), 'the location shown').toBe(replaced);
				expect(`${window.location.pathname}${window.location.hash}`).toBe('/legal#terms');
				expect(window.history.length, 'no entry added').toBe(entries);
				runDueTasks();
				expect(pops(), 'none reported').toBe(0);
				expect(shownKey(), 'the location the router shows').toBe(replaced);
				expect(createdByBrowser(shownKey()), 'not an entry the browser created').toBe(false);
			} finally {
				stop();
				vi.useRealTimers();
			}
		});
	});

	it('reports no entry once its listeners are removed', () => {
		window.history.replaceState(null, '', '/legal#terms');
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		withNavigation(() => {
			try {
				const stop = keyHistoryEntries();
				const pops = countPops();
				window.history.replaceState(null, '', '/legal#terms');
				stop();
				runDueTasks();
				expect(pops(), 'none reported').toBe(0);
			} finally {
				vi.useRealTimers();
			}
		});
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

describe('the position of the first location', () => {
	/** Lays the document out `height` pixels high in a window 800 pixels high. */
	function layOut(height: number): void {
		vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(height);
		vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(800);
	}

	beforeEach(() => {
		vi.resetModules();
		window.sessionStorage.clear();
		window.scrollTo(0, 0);
		// A page that scrolls.
		layOut(2000);
	});

	/** Makes the document one loaded by a navigation of `type`, as Navigation Timing reports it. */
	function loadedBy(type: NavigationTimingType): void {
		const entry = {
			name: window.location.href,
			entryType: 'navigation',
			startTime: 0,
			duration: 0,
			type,
			toJSON: () => ({ type }),
		};
		vi.spyOn(performance, 'getEntriesByType').mockImplementation((entryType) =>
			entryType === 'navigation' ? [entry] : [],
		);
	}

	/** Loads a new document at `/legal#terms`, in the entry of `abc12345`: the module starts again. */
	async function loadDocument(): Promise<typeof import('../app/lib/scroll.ts')> {
		window.sessionStorage.setItem(
			SCROLL_STORAGE_KEY,
			JSON.stringify({ abc12345: 900, def67890: 40 }),
		);
		window.history.replaceState({ key: 'abc12345', idx: 0 }, '', '/legal#terms');
		return import('../app/lib/scroll.ts');
	}

	it('is left to the first layout, which finds the position kept before a reload', async () => {
		loadedBy('reload');
		const scroll = await loadDocument();
		function Restoration(): ReactNode {
			scroll.useScrollRestoration();
			return null;
		}
		const scrollTo = vi.spyOn(window, 'scrollTo');
		render(
			<BrowserRouter>
				<Restoration />
			</BrowserRouter>,
		);
		expect(
			scrollTo,
			'the first location is not placed before it is laid out',
		).not.toHaveBeenCalled();
		expect(scroll.keptPosition('abc12345'), 'the entry shown').toBe(900);
		expect(scroll.keptPosition('def67890'), 'another entry').toBe(40);
		expect(scroll.keptPosition('ghi13579'), 'an entry never shown').toBeUndefined();
		window.scrollTo(0, 120);
		window.dispatchEvent(new Event('scroll'));
		expect(scroll.keptPosition('abc12345'), 'after a scroll of the document').toBe(900);
		// Laid out again as it is hidden, the page moves without a scroll event.
		window.scrollTo(0, 100);
		window.dispatchEvent(new Event('pagehide'));
		expect(JSON.parse(window.sessionStorage.getItem(SCROLL_STORAGE_KEY) ?? '{}')).toEqual({
			abc12345: 120,
			def67890: 40,
		});
	});

	it('is recorded as the document is hidden for an entry shown without a scroll since', async () => {
		loadedBy('navigate');
		const scroll = await loadDocument();
		function Restoration(): ReactNode {
			scroll.useScrollRestoration();
			return null;
		}
		render(
			<BrowserRouter>
				<Restoration />
			</BrowserRouter>,
		);
		window.scrollTo(0, 60);
		window.dispatchEvent(new Event('pagehide'));
		expect(JSON.parse(window.sessionStorage.getItem(SCROLL_STORAGE_KEY) ?? '{}')).toEqual({
			abc12345: 60,
			def67890: 40,
		});
	});

	/** The positions kept in `sessionStorage`. */
	function keptPositions(): unknown {
		return JSON.parse(window.sessionStorage.getItem(SCROLL_STORAGE_KEY) ?? '{}');
	}

	it('is none for an entry shown while the page is split into screens, as high as the window', async () => {
		loadedBy('back_forward');
		const scroll = await loadDocument();
		function Restoration(): ReactNode {
			scroll.useScrollRestoration();
			return null;
		}
		render(
			<BrowserRouter>
				<Restoration />
			</BrowserRouter>,
		);
		expect(scroll.keptPosition('abc12345'), 'the position kept before').toBe(900);
		layOut(800);
		window.dispatchEvent(new Event('pagehide'));
		expect(keptPositions(), 'hidden while split').toEqual({ def67890: 40 });
	});

	it('is forgotten when the page is split into screens after its last scroll', async () => {
		loadedBy('navigate');
		const scroll = await loadDocument();
		function Restoration(): ReactNode {
			scroll.useScrollRestoration();
			return null;
		}
		render(
			<BrowserRouter>
				<Restoration />
			</BrowserRouter>,
		);
		window.scrollTo(0, 120);
		window.dispatchEvent(new Event('scroll'));
		// A resize splits the page, which its measure takes back to the top of the window.
		layOut(800);
		window.scrollTo(0, 0);
		window.dispatchEvent(new Event('scroll'));
		window.dispatchEvent(new Event('pagehide'));
		expect(keptPositions(), 'split after a scroll').toEqual({ def67890: 40 });
		// Laid out again, the page scrolls at the top, then is split without a scroll.
		layOut(2000);
		window.dispatchEvent(new Event('pagehide'));
		expect(keptPositions(), 'scrolling again, at the top').toEqual({ abc12345: 0, def67890: 40 });
		window.dispatchEvent(new Event('scroll'));
		layOut(800);
		window.dispatchEvent(new Event('pagehide'));
		expect(keptPositions(), 'split without a scroll since').toEqual({ def67890: 40 });
	});

	it('is forgotten each time the terminal splits the page into screens, the first location shown included', async () => {
		loadedBy('back_forward');
		const scroll = await loadDocument();
		let navigate: NavigateFunction | null = null;
		function Restoration(): ReactNode {
			scroll.useScrollRestoration();
			navigate = useNavigate();
			return null;
		}
		render(
			<BrowserRouter>
				<Restoration />
			</BrowserRouter>,
		);
		/** Splits the page of the entry of `key` into screens, as the terminal does. */
		const split = (key: string): void => {
			layOut(800);
			scroll.forgetPosition(key);
		};
		/** Shows the entry of `key` at `address`, as Back and Forward do. */
		const traverse = (key: string, idx: number, address: string): void => {
			const state = { key, idx };
			window.history.replaceState(state, '', address);
			act(() => {
				window.dispatchEvent(new PopStateEvent('popstate', { state }));
			});
		};
		const scrollTo = vi.spyOn(window, 'scrollTo');
		// The document is loaded again into its entry, which the terminal's first layout splits.
		split('abc12345');
		act(() => {
			navigate?.('/skills');
		});
		const pushed = stateKey();
		if (typeof pushed !== 'string') {
			throw new Error('the router pushed an entry without a key');
		}
		// The page scrolls again.
		layOut(2000);
		traverse('abc12345', 0, '/legal#terms');
		expect(
			scrollTo,
			'the first location, split, shown again where the page scrolls: at the top',
		).toHaveBeenLastCalledWith(0, 0);

		window.scrollTo(0, 300);
		window.dispatchEvent(new Event('scroll'));
		traverse(pushed, 1, '/skills');
		// A resize splits the pages into screens.
		split(pushed);
		traverse('abc12345', 0, '/legal#terms');
		split('abc12345');
		traverse(pushed, 1, '/skills');
		split(pushed);
		layOut(2000);
		traverse('abc12345', 0, '/legal#terms');
		expect(
			scrollTo,
			'an entry shown again while split, then where the page scrolls: at the top',
		).toHaveBeenLastCalledWith(0, 0);
	});

	it('is recorded as the document is hidden when the terminal has forgotten it since the last scroll', async () => {
		loadedBy('navigate');
		const scroll = await loadDocument();
		function Restoration(): ReactNode {
			scroll.useScrollRestoration();
			return null;
		}
		render(
			<BrowserRouter>
				<Restoration />
			</BrowserRouter>,
		);
		window.scrollTo(0, 0);
		window.dispatchEvent(new Event('scroll'));
		// At the top, a resize splits the page without a scroll, then lays it out again.
		layOut(800);
		scroll.forgetPosition('abc12345');
		layOut(2000);
		window.dispatchEvent(new Event('pagehide'));
		expect(keptPositions(), 'where the page scrolls again').toEqual({
			abc12345: 0,
			def67890: 40,
		});
	});

	it('is the position kept after Back or Forward from another document, and none otherwise', async () => {
		loadedBy('back_forward');
		const returned = await loadDocument();
		expect(returned.keptPosition('abc12345'), 'Back or Forward').toBe(900);
		vi.resetModules();
		loadedBy('navigate');
		const typed = await loadDocument();
		expect(typed.keptPosition('abc12345'), 'an address typed').toBeUndefined();
	});
});
