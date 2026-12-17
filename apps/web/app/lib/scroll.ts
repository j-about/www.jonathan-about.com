/**
 * Scroll position across client-side navigation.
 *
 * The position of each history entry is recorded under its location key
 * while it is shown, and kept in `sessionStorage` when the document is
 * hidden, so that it survives a reload. An entry shown while its page is
 * split into screens, as high as the window, has none, its address naming the
 * screen shown (`?page`): the terminal forgets it each time it splits the page
 * (`forgetPosition`), and only a later scroll where the page scrolls, or the
 * document hidden then, records one again; shown again where the page scrolls
 * without one, it starts at its fragment's target or at the top. When a
 * location is shown:
 *
 * - an entry with a recorded position (back and forward buttons) returns to
 *   it;
 * - otherwise a location with a hash scrolls its target into view;
 * - otherwise the page starts at the top.
 *
 * The first location shown is placed by the terminal's first layout
 * (`app/lib/use-screens.ts`), not here: until the page is laid out, it is one
 * window high, which no recorded position fits. A page that then scrolls
 * returns to the position kept for its entry after a reload, or after Back or
 * Forward from another document (`keptPosition`), and otherwise to its
 * fragment's target; a page split into screens shows the screen of its
 * address. The browser's own restoration is turned off while the document is
 * shown, and on again when it is hidden, so that leaving the site restores as
 * usual. The browser keeps it for each entry: an entry that the router pushes
 * takes it from the entry shown, and each entry the browser reports with
 * `popstate` gets it turned off too, since WebKit gives an entry it creates
 * for a fragment its own restoration, which would otherwise take the page
 * back to the fragment after Back or Forward has returned it to its place.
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
 * (Firefox 147 and later), an entry that Firefox puts in place of the entry
 * shown, without `popstate`, for the address shown loaded again with its
 * fragment, is reported with `popstate` too (`keyHistoryEntries`).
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

/** The positions kept in `sessionStorage` when this document was loaded, read once first needed. */
let keptPositions: ReadonlyMap<string, number> | null = null;
/** The positions recorded so far: those kept, then those of this document. */
let positionStore: Map<string, number> | null = null;

function positionsKept(): ReadonlyMap<string, number> {
	keptPositions ??= readPositions();
	return keptPositions;
}

function recordedPositions(): Map<string, number> {
	positionStore ??= new Map(positionsKept());
	return positionStore;
}

/**
 * Whether this document was loaded into a history entry it was shown in
 * before: a reload, or Back or Forward to it from another document. An
 * address typed or a link followed is a navigation, also the address shown
 * typed again with its fragment where WebKit loads the document again into
 * its entry.
 */
function loadedIntoShownEntry(): boolean {
	const [entry] = performance.getEntriesByType('navigation');
	const type: unknown = entry !== undefined && 'type' in entry ? entry.type : undefined;
	return type === 'reload' || type === 'back_forward';
}

/**
 * The position at which the history entry of `key` was last shown, kept when
 * the site's previous document in the tab was hidden, when this document was
 * loaded into that entry again (`loadedIntoShownEntry`); `undefined` when
 * there is none or when the document was loaded otherwise. Scrolls of this
 * document do not change it.
 */
export function keptPosition(key: string): number | undefined {
	return loadedIntoShownEntry() ? positionsKept().get(key) : undefined;
}

/**
 * Forgets the position recorded for the history entry of `key`: the terminal
 * calls it each time it splits the page of the entry shown into screens, as
 * high as the window, its address then naming the screen shown
 * (`app/lib/use-screens.ts`).
 */
export function forgetPosition(key: string): void {
	recordedPositions().delete(key);
}

/** Whether the window scrolls: a page split into screens is as high as the window. */
function windowScrolls(): boolean {
	const root = document.documentElement;
	return root.scrollHeight > root.clientHeight;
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
 * which therefore reads the key. Firefox puts a new entry in place of the
 * entry shown, without `popstate`, when the address it shows, with its
 * fragment, is loaded again (typed again in the address bar, or a link to it
 * followed by the browser): the new entry has no state, and the router, which
 * has not heard of it, still shows the location of the entry replaced. Where
 * the browser has the Navigation API, a listener of `currententrychange`
 * reports such an entry, at the same address with a fragment and without a
 * key, with `popstate`, as Chromium and WebKit report the entries they
 * create: once the browser is done with the navigation (it has then scrolled
 * to the fragment's target and moved focus), unless the entry has its key by
 * then, `popstate` having reported it. The router then shows a new location,
 * the entry the browser has just created (`createdByBrowser`). The
 * replacements the application makes all leave a key in the entry's state,
 * and are not reported: the router's, for a link to the address shown, give
 * the entry a new key, the pager's (`app/lib/use-screens.ts`) keep the key of
 * the entry shown, and `keyHistoryEntry` gives one to an entry without it.
 * Returns the removal of the listeners.
 */
export function keyHistoryEntries(): () => void {
	createdKey = null;
	keyHistoryEntry();
	const navigation = windowNavigation();
	/** The report of an entry replaced without `popstate`, while it is due. */
	let report: number | null = null;
	const onPop = (): void => {
		createdKey = keyHistoryEntry();
	};
	const reportReplacedEntry = (): void => {
		report = null;
		if (keyedState(window.history) === null) {
			window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
		}
	};
	const onEntryChange = (event: NavigationCurrentEntryChangeEvent): void => {
		const url = navigation?.currentEntry?.url;
		if (
			event.navigationType === 'replace' &&
			keyedState(window.history) === null &&
			url !== undefined &&
			url !== null &&
			event.from.url === url &&
			url.includes('#')
		) {
			report ??= window.setTimeout(reportReplacedEntry);
		}
	};
	window.addEventListener('popstate', onPop);
	navigation?.addEventListener('currententrychange', onEntryChange);
	return () => {
		window.removeEventListener('popstate', onPop);
		navigation?.removeEventListener('currententrychange', onEntryChange);
		if (report !== null) {
			window.clearTimeout(report);
		}
	};
}

/**
 * Whether the history entry of `key` is the one that the browser has just
 * created, without state, for a fragment it navigated to itself (typed in the
 * address bar, or a link it followed), also in place of the entry shown:
 * `keyHistoryEntries` gave it its key at the latest `popstate`, the browser's
 * or the one it dispatches for an entry that Firefox replaces (with the
 * Navigation API). An entry reached again with Back or Forward has its key
 * already when `popstate` reports it, also one that the browser created.
 */
export function createdByBrowser(key: string): boolean {
	return key === createdKey;
}

export function useScrollRestoration(): void {
	const location = useLocation();
	const shownKey = useRef<string | null>(null);
	/** Whether a scroll since the location shown was shown has recorded its position. */
	const scrollRecorded = useRef(false);

	useLayoutEffect(() => {
		if (shownKey.current === location.key) {
			return;
		}
		const first = shownKey.current === null;
		shownKey.current = location.key;
		scrollRecorded.current = false;
		if (first) {
			return;
		}
		// The terminal, rendered inside, has laid the location out by now, and forgotten its position
		// if it has split the page into screens (`app/lib/use-screens.ts`).
		const recorded = recordedPositions().get(location.key);
		if (recorded !== undefined) {
			window.scrollTo(0, recorded);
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
		/**
		 * Records the position of the entry shown, or forgets it while the window does not scroll;
		 * returns whether it recorded one.
		 */
		const recordShown = (): boolean => {
			const key = shownKey.current;
			if (key === null) {
				return false;
			}
			if (!windowScrolls()) {
				recordedPositions().delete(key);
				return false;
			}
			recordedPositions().set(key, window.scrollY);
			return true;
		};
		const record = (): void => {
			scrollRecorded.current = recordShown();
		};
		// The page can be laid out again as the document is hidden, as Chromium does on a phone,
		// which moves it: the position recorded at the last scroll since the location was shown
		// stands while the window scrolls, unless the terminal has forgotten it since; otherwise the
		// position of the moment is recorded, or none while the window does not scroll.
		const hide = (): void => {
			const key = shownKey.current;
			const standing = scrollRecorded.current && key !== null && recordedPositions().has(key);
			if (!standing || !windowScrolls()) {
				recordShown();
			}
			writePositions(recordedPositions());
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
