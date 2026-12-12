/**
 * Scroll position across client-side navigation.
 *
 * The position of each history entry is recorded under its location key
 * while it is shown, and kept in `sessionStorage` when the document is
 * hidden, so that it survives a reload. When a location is shown:
 *
 * - an entry with a recorded position (back and forward buttons) returns to
 *   it;
 * - otherwise a location with a hash scrolls its target into view;
 * - otherwise the page starts at the top.
 *
 * The first location shown only returns to its recorded position, if any:
 * the browser has already placed a fresh document. The browser's own
 * restoration is turned off while the document is shown, and on again when
 * it is hidden, so that leaving the site restores as usual. The browser keeps
 * it for each entry: an entry that the router pushes takes it from the entry
 * shown, and each entry the browser reports with `popstate` gets it turned
 * off too, since WebKit gives an entry it creates for a fragment its own
 * restoration, which would otherwise take the page back to the fragment after
 * Back or Forward has returned it to its place.
 *
 * React Router keys every history entry it creates, but reads an entry the
 * browser creates as `default` when its state has no key: the entry a
 * document is loaded in, and each entry of a fragment typed in the address
 * bar or of a link the browser follows, the same key for all of them. Before
 * the router starts, `keyHistoryEntries` gives the current entry a key of its
 * own, kept in its state across reloads, and gives one to each new entry as
 * the browser reports it (`popstate`), before the router reads it: each
 * entry is then a new location, with its own position. The router reports
 * both a new entry and one reached again with Back or Forward as a pop;
 * `createdByBrowser` tells them apart, the new entry being the one without a
 * key when `popstate` reports it. Where the browser has the Navigation API
 * (Firefox 147 and later), an entry that Firefox replaces without `popstate`
 * gets the state of the entry it replaced back at once (`keyHistoryEntries`).
 */

import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation } from 'react-router';

/** `sessionStorage` key of the recorded positions. */
export const SCROLL_STORAGE_KEY = 'ja:scroll-positions';

function readPositions(): Map<string, number> {
	const positions = new Map<string, number>();
	let value: unknown;
	try {
		value = JSON.parse(window.sessionStorage.getItem(SCROLL_STORAGE_KEY) ?? '{}');
	} catch {
		return positions;
	}
	if (typeof value === 'object' && value !== null) {
		for (const [key, position] of Object.entries(value)) {
			if (typeof position === 'number' && Number.isFinite(position)) {
				positions.set(key, position);
			}
		}
	}
	return positions;
}

function writePositions(positions: ReadonlyMap<string, number>): void {
	try {
		window.sessionStorage.setItem(
			SCROLL_STORAGE_KEY,
			JSON.stringify(Object.fromEntries(positions)),
		);
	} catch {
		// Storage may be full or disabled: positions are then kept for this document only.
	}
}

function hashTarget(hash: string): HTMLElement | null {
	if (hash.length <= 1) {
		return null;
	}
	try {
		return document.getElementById(decodeURIComponent(hash.slice(1)));
	} catch {
		return null;
	}
}

/** A history entry key, in the form React Router creates. */
function createKey(): string {
	return Math.random().toString(36).slice(2, 10);
}

/** The state of the current history entry when it has a key, `null` otherwise. */
function keyedState(history: History): object | null {
	const state: unknown = history.state;
	return typeof state === 'object' &&
		state !== null &&
		typeof Reflect.get(state, 'key') === 'string'
		? state
		: null;
}

/**
 * Gives the current history entry a key in its state when it has none;
 * returns that key, or `null` when the entry has one already.
 */
export function keyHistoryEntry(history: History = window.history): string | null {
	if (keyedState(history) !== null) {
		return null;
	}
	const state: unknown = history.state;
	const entry: object = typeof state === 'object' && state !== null ? state : {};
	const key = createKey();
	history.replaceState({ ...entry, key }, '');
	return key;
}

/**
 * The key that `keyHistoryEntries` gave the entry of the latest `popstate`,
 * `null` when that entry had a key already.
 */
let createdKey: string | null = null;

/** The Navigation API of the window, `null` in a browser without it. */
function windowNavigation(): Navigation | null {
	return 'navigation' in window ? window.navigation : null;
}

/**
 * Keys the current history entry (`keyHistoryEntry`), then every entry the
 * browser reports with `popstate`, in a listener added before the router's,
 * which therefore reads the key. Firefox replaces the entry shown, without
 * `popstate`, when the address it shows is loaded again with its fragment
 * (typed again in the address bar): the new entry has no state, and the
 * router, which has not heard of it, still shows the key of the entry
 * replaced. Where the browser has the Navigation API, a listener of
 * `currententrychange` gives such an entry, replaced by one at the same
 * address and without a key, the state of the entry it replaced, as soon as
 * it is replaced, so that Back and Forward later find it by its key. Returns
 * the removal of the listeners.
 */
export function keyHistoryEntries(): () => void {
	createdKey = null;
	keyHistoryEntry();
	const navigation = windowNavigation();
	/** The state of the entry shown, as last seen with a key. */
	let shownState = keyedState(window.history);
	const onPop = (): void => {
		createdKey = keyHistoryEntry();
	};
	const onEntryChange = (event: NavigationCurrentEntryChangeEvent): void => {
		const state = keyedState(window.history);
		if (state !== null) {
			shownState = state;
		} else if (
			event.navigationType === 'replace' &&
			shownState !== null &&
			event.from.url === navigation?.currentEntry?.url
		) {
			window.history.replaceState(shownState, '');
		}
	};
	window.addEventListener('popstate', onPop);
	navigation?.addEventListener('currententrychange', onEntryChange);
	return () => {
		window.removeEventListener('popstate', onPop);
		navigation?.removeEventListener('currententrychange', onEntryChange);
	};
}

/**
 * Whether the history entry of `key` is the one that the browser has just
 * created, without state, for a fragment it navigated to itself (typed in the
 * address bar, or a link it followed): `keyHistoryEntries` gave it its key at
 * the latest `popstate`. An entry reached again with Back or Forward has its
 * key already when `popstate` reports it, also one that the browser created,
 * and one that Firefox replaced where `keyHistoryEntries` could give it back
 * its state (with the Navigation API).
 */
export function createdByBrowser(key: string): boolean {
	return key === createdKey;
}

export function useScrollRestoration(): void {
	const location = useLocation();
	const positions = useRef<Map<string, number> | null>(null);
	const shownKey = useRef<string | null>(null);

	useLayoutEffect(() => {
		if (shownKey.current === location.key) {
			return;
		}
		positions.current ??= readPositions();
		const first = shownKey.current === null;
		shownKey.current = location.key;
		const recorded = positions.current.get(location.key);
		if (recorded !== undefined) {
			window.scrollTo(0, recorded);
			return;
		}
		if (first) {
			return;
		}
		const target = hashTarget(location.hash);
		if (target !== null) {
			target.scrollIntoView();
			return;
		}
		window.scrollTo(0, 0);
	}, [location.key, location.hash]);

	useEffect(() => {
		const turnOff = (): void => {
			window.history.scrollRestoration = 'manual';
		};
		turnOff();
		const record = (): void => {
			if (shownKey.current !== null) {
				positions.current ??= readPositions();
				positions.current.set(shownKey.current, window.scrollY);
			}
		};
		const hide = (): void => {
			record();
			if (positions.current !== null) {
				writePositions(positions.current);
			}
			window.history.scrollRestoration = 'auto';
		};
		const show = (event: PageTransitionEvent): void => {
			if (event.persisted) {
				turnOff();
			}
		};
		window.addEventListener('scroll', record, { passive: true });
		window.addEventListener('popstate', turnOff);
		window.addEventListener('pagehide', hide);
		window.addEventListener('pageshow', show);
		return () => {
			window.removeEventListener('scroll', record);
			window.removeEventListener('popstate', turnOff);
			window.removeEventListener('pagehide', hide);
			window.removeEventListener('pageshow', show);
		};
	}, []);
}
