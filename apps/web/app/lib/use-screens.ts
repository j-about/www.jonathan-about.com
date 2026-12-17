/**
 * Screens of the terminal in the browser (see `app/lib/screens.ts`): splits
 * the output of the page into screens, splits it again on every change that
 * can change how it fits (`app/lib/layout-changes.ts`), shows the screen asked
 * for, keeps `?page=n` in the address bar and applies the focus rule
 * (`app/lib/focus.ts`) after every screen change.
 *
 * The terminal element carries `data-screens`:
 *
 * - `pending` while the website's stylesheet does not apply yet. The module
 *   script runs as soon as it has loaded, which can be before the
 *   stylesheet: the output is split once the stylesheet applies, and shows
 *   the screen asked for in the meantime.
 * - `measure` while the blocks are measured, which gives the output the
 *   width it has once split.
 * - `fit` once the output is split, `scroll` when a block cannot fit on a
 *   screen and the page scrolls instead.
 *
 * Without the attribute (before hydration) and while `pending`, the
 * stylesheet lays the terminal out as in `fit` mode, so splitting does not
 * move anything on the first screen.
 *
 * Each split shows the screen that holds its anchor: the fragment's target or
 * the first block of the `?page` screen for a new page, the last block for a
 * command's output, the first block of the screen the visitor moves to. A
 * split for any other change keeps the screen of the focused block, or of the
 * anchor. Each split into screens forgets the scroll position recorded for
 * the entry shown, whose address names its screen (`forgetPosition`,
 * `app/lib/scroll.ts`), and has everything outside the output on the
 * display. When the page scrolls instead, a new page scrolls to its
 * fragment's target, and a split for any change but a new location keeps the
 * focused element of the page, in the output or not, on the display if it
 * was there before the change that calls for it (`focusToKeep`,
 * `app/lib/focus.ts`): a page that leaves fit mode scrolls to its anchor, at
 * the top of the window (the last block for a command's output, otherwise
 * the focused element of the output, or else the anchor of the screen
 * shown), then just enough to bring the focused element inside the window;
 * a page split again in scroll mode keeps the focused element where it was,
 * moved just enough to be inside the window, and otherwise the block at the
 * top of the window. When a link changes the fragment, or
 * opens a page at one (React Router pushes or replaces the location; links to
 * a fragment of the output are followed by `app/lib/fragment-links.ts`), the
 * fragment's target takes focus once it is shown, on its screen or scrolled
 * into view; so it does for a fragment that the browser navigates to itself,
 * typed in the address bar, also the address shown typed again, a new entry
 * that the router reports as a pop (`createdByBrowser`, `app/lib/scroll.ts`),
 * where the browser would move focus to the document. When the page scrolls,
 * the location the document was loaded at returns to the position kept for its
 * entry after a reload, or after Back or Forward from another document
 * (`keptPosition`, `app/lib/scroll.ts`), and otherwise scrolls to its
 * fragment's target; it leaves focus where the browser puts it, but focus on
 * an element that this scroll takes off the display moves to the fragment's
 * target if it is on the display, and otherwise to the first block on the
 * display (`keepFocusedElementOnDisplay`). Focus on the output itself, which a
 * browser can give it while it scrolls on its own before the first split,
 * moves to the fragment's target or the first block on the display once the
 * page is split or scrolls, when the output no longer does
 * (`keepFocusOffOutput`). After Back or Forward within the page (a pop), once
 * the place of the entry is restored (as its screen is shown, or once the
 * page has scrolled back to it), focus that the visitor cannot see, in the
 * output or not, moves to the fragment's target if it is on the display, and
 * otherwise to the first block on the display (`keepFocusOnDisplay`,
 * `app/lib/focus.ts`); focus the visitor can see stays where it is. The same
 * rule applies once a new entry that the browser has created for a fragment
 * is placed. When the fragment names an element of the output, that element
 * has focus by then; when it names nothing in the output (the skip link's,
 * which names the main area), the page shows the screen of `?page`, or starts
 * at the element named or at the top, and focus that the browser has moved to
 * the element named stays there, while focus left off the display moves.
 *
 * The screen of a new page comes from the location React Router shows,
 * which a navigation changes once the next page's data has arrived; the
 * address bar changes as soon as a link is followed. While the two name
 * different pages, the shown page's screens leave the address as it is.
 */

import {
	type RefObject,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from 'react';
import { NavigationType, useLocation, useNavigationType } from 'react-router';
import { fitArt, fitArtWidth, reachScrollingArt } from './art-fit.ts';
import {
	focusToKeep,
	focusUntilBlur,
	keepFocusedElementOnDisplay,
	keepFocusOffOutput,
	keepFocusOnDisplay,
	keepFocusOnScreen,
	type NotedFocus,
	noteFocus,
	scrollOnDisplay,
	topOnDisplay,
} from './focus.ts';
import { fragmentTarget } from './fragment-links.ts';
import { type LayoutChanges, watchLayoutChanges } from './layout-changes.ts';
import {
	type Address,
	clampScreen,
	HIDDEN_ATTRIBUTE,
	measureBlocks,
	outputBlocks,
	outputHeight,
	outputOverflow,
	pageAddress,
	parsePageParameter,
	planScreens,
	SCREENS_ATTRIBUTE,
	type ScreenPlan,
	screenOf,
	showAllBlocks,
	showScreen,
} from './screens.ts';
import { createdByBrowser, forgetPosition, keptPosition } from './scroll.ts';

export type ScreensMode = 'fit' | 'scroll';

export interface ScreensState {
	/** Visible screen, from 1. */
	readonly position: number;
	readonly count: number;
	readonly mode: ScreensMode;
}

/** Which screen to show after the output is split again. */
export type ScreenTarget =
	/** The screen of the address (`#fragment`, then `?page=n`): a new page. */
	| 'address'
	/** The screen of the focused block or of the anchor: resize, fonts, styles, content. */
	| 'keep'
	/** The last screen: a command has printed its output. */
	| 'last';

export interface Screens {
	readonly state: ScreensState;
	/** Splits the output again and shows `target`. */
	layout(target: ScreenTarget): void;
	/** Shows screen `index` (from 0); returns whether the screen changed. */
	show(index: number): boolean;
}

/** Custom property that the website's stylesheet sets on the terminal (`app/app.css`). */
export const STYLESHEET_PROPERTY = '--terminal-stylesheet';

const INITIAL_STATE: ScreensState = { position: 1, count: 1, mode: 'fit' };

/** Whether the website's stylesheet applies to `terminal`. */
function stylesheetApplies(terminal: HTMLElement): boolean {
	return getComputedStyle(terminal).getPropertyValue(STYLESHEET_PROPERTY).trim() !== '';
}

/** The screen to show for `target`, asked for after `pending`: `keep` replaces no other. */
function nextTarget(pending: ScreenTarget | null, target: ScreenTarget): ScreenTarget {
	return target === 'keep' && pending !== null ? pending : target;
}

/** Writes screen `position` of the page at `shown` into the address's `?page`. */
function replacePageParameter(shown: Address, position: number): void {
	const next = pageAddress(window.location, shown, position);
	if (next !== null) {
		window.history.replaceState(window.history.state, '', next);
	}
}

/** Index of the block holding `element`, or of the first block inside it; `-1` for neither. */
function blockIndexOf(blocks: readonly HTMLElement[], element: Element | null): number {
	if (element === null) {
		return -1;
	}
	const holder = element.closest('[data-block]');
	const block = holder ?? element.querySelector('[data-block]');
	return block instanceof HTMLElement ? blocks.indexOf(block) : -1;
}

/**
 * How showing a screen keeps focus on the display: `screen` moves focus that
 * is on a hidden screen to the first block of the screen shown
 * (`keepFocusOnScreen`); `display`, after Back or Forward within the page,
 * moves focus that the visitor cannot see, on the document too, to
 * `preferred` (the fragment's target) when it is shown, and otherwise to the
 * first block shown (`keepFocusOnDisplay`).
 */
type FocusRule =
	| { readonly kind: 'screen' }
	| { readonly kind: 'display'; readonly preferred: HTMLElement | null };

const SCREEN_RULE: FocusRule = { kind: 'screen' };

/** An element that a split of a page that scrolls keeps in the window, and its top there. */
interface ScrollHold {
	readonly element: Element;
	readonly top: number;
}

/**
 * What a split of a page that scrolls keeps in place: `kept`, the focused
 * element that the split keeps on the display (`focusToKeep`), moved just
 * enough to be inside the window; otherwise the first block at the top of the
 * window, when the document is scrolled.
 */
function holdScroll(blocks: readonly HTMLElement[], kept: Element | null): ScrollHold | null {
	if (kept !== null) {
		return { element: kept, top: topOnDisplay(kept) };
	}
	if (window.scrollY <= 0) {
		return null;
	}
	for (const block of blocks) {
		const box = block.getBoundingClientRect();
		if (box.bottom > 0) {
			return { element: block, top: box.top };
		}
	}
	return null;
}

/**
 * Scrolls the document so that the top of `element` is at the top of the
 * window, as far as the document scrolls: what `element.scrollIntoView()`
 * does when only the document scrolls. Firefox can leave `scrollIntoView`
 * without effect on an element it has just scrolled into view itself, as the
 * target of a fragment typed in the address bar, once the measure step has
 * taken the document back to its top; scrolling the document works there.
 */
function scrollToTop(element: Element): void {
	window.scrollBy(0, element.getBoundingClientRect().top);
}

/** Scrolls the document so that the element of `hold` is at its top. */
function restoreScroll(hold: ScrollHold): void {
	if (hold.element.isConnected) {
		window.scrollBy(0, hold.element.getBoundingClientRect().top - hold.top);
	}
}

export function useScreens(terminalRef: RefObject<HTMLElement | null>): Screens {
	const location = useLocation();
	const navigationType = useNavigationType();
	/** The location shown, once committed. */
	const shownRef = useRef<Address>(location);
	/**
	 * Whether the browser restores the location shown: the one the document was loaded at, or an
	 * entry reached again with Back or Forward. Not for a pop to an entry that the browser has
	 * just created for a fragment (`createdByBrowser`), shown as a link to that fragment is.
	 */
	const restoredRef = useRef(true);
	/** Key and path of the location shown last, `null` before the first. */
	const lastShownRef = useRef<{ readonly key: string; readonly pathname: string } | null>(null);
	/** Whether the location shown was reached with Back or Forward within the page shown before. */
	const popWithinPageRef = useRef(false);
	/**
	 * Whether the location shown is an entry that the browser has just created within the page
	 * shown before, for a fragment it navigated to itself (`createdByBrowser`).
	 */
	const createdWithinPageRef = useRef(false);
	/** Whether the location shown is the one the document was loaded at. */
	const documentLocationRef = useRef(true);
	/**
	 * The position kept for the entry of the location the document was loaded at, after a reload
	 * or after Back or Forward from another document (`keptPosition`, `app/lib/scroll.ts`);
	 * `undefined` for any other location.
	 */
	const documentPlaceRef = useRef<number | undefined>(undefined);
	const [state, setState] = useState<ScreensState>(INITIAL_STATE);
	const planRef = useRef<ScreenPlan>({ mode: 'fit', screens: [{ start: 0, end: 0 }] });
	const blocksRef = useRef<HTMLElement[]>([]);
	const outputRef = useRef<HTMLElement | null>(null);
	const indexRef = useRef(0);
	/** Element whose screen the splits show (see the top of this file). */
	const anchorRef = useRef<Element | null>(null);
	/** Screen asked for while the stylesheet does not apply yet. */
	const pendingRef = useRef<ScreenTarget | null>(null);
	/** The focused element of the page when last noted, and whether it was on the display then. */
	const notedFocusRef = useRef<NotedFocus | null>(null);
	const changesRef = useRef<LayoutChanges | null>(null);

	useLayoutEffect(() => {
		const previous = lastShownRef.current;
		const pop = navigationType === NavigationType.Pop;
		const created = pop && createdByBrowser(location.key);
		const restored = pop && !created;
		const withinPage =
			previous !== null && previous.key !== location.key && previous.pathname === location.pathname;
		popWithinPageRef.current = restored && withinPage;
		createdWithinPageRef.current = created && withinPage;
		documentLocationRef.current = previous === null;
		documentPlaceRef.current = previous === null ? keptPosition(location.key) : undefined;
		lastShownRef.current = { key: location.key, pathname: location.pathname };
		shownRef.current = location;
		restoredRef.current = restored;
	}, [location, navigationType]);

	const output = useCallback((): HTMLElement | null => {
		return terminalRef.current?.querySelector<HTMLElement>('[data-output]') ?? null;
	}, [terminalRef]);

	/** Notes the focused element of the page and whether it is on the display. */
	const notePageFocus = useCallback((): void => {
		const terminal = terminalRef.current;
		notedFocusRef.current = terminal === null ? null : noteFocus(terminal);
	}, [terminalRef]);

	/** Shows screen `index` of the split and applies `focus`; returns whether the screen changed. */
	const present = useCallback((index: number, focus: FocusRule): boolean => {
		const plan = planRef.current;
		const element = outputRef.current;
		if (plan.mode === 'scroll' || element === null) {
			return false;
		}
		const next = clampScreen(index, plan.screens.length);
		const screen = plan.screens[next];
		if (screen === undefined) {
			return false;
		}
		const changed = next !== indexRef.current;
		indexRef.current = next;
		showScreen(element, blocksRef.current, screen);
		element.scrollTop = 0;
		changesRef.current?.watchEnd(element, blocksRef.current[screen.end - 1] ?? null);
		if (focus.kind === 'display') {
			keepFocusOnDisplay(element, focus.preferred);
		} else {
			keepFocusOnScreen(element);
		}
		setState({ position: next + 1, count: plan.screens.length, mode: 'fit' });
		replacePageParameter(shownRef.current, next + 1);
		return changed;
	}, []);

	const show = useCallback(
		(index: number): boolean => {
			const changed = present(index, SCREEN_RULE);
			const plan = planRef.current;
			if (plan.mode === 'fit') {
				anchorRef.current = blocksRef.current[plan.screens[indexRef.current]?.start ?? 0] ?? null;
			}
			return changed;
		},
		[present],
	);

	const layout = useCallback(
		(target: ScreenTarget): void => {
			const terminal = terminalRef.current;
			const element = output();
			if (terminal === null || element === null) {
				return;
			}
			if (!stylesheetApplies(terminal)) {
				pendingRef.current = nextTarget(pendingRef.current, target);
				terminal.setAttribute(SCREENS_ATTRIBUTE, 'pending');
				return;
			}
			const wanted = nextTarget(pendingRef.current, target);
			pendingRef.current = null;
			const changes = changesRef.current;
			const previousMode = terminal.getAttribute(SCREENS_ATTRIBUTE);
			const previousBlocks = blocksRef.current;
			const active = document.activeElement;
			const focused = active !== null && element.contains(active) ? active : null;
			const keptFocus = wanted === 'address' ? null : focusToKeep(notedFocusRef.current, element);
			// Measuring lays the terminal out one window high, which scrolls the document to the top.
			const hold =
				previousMode === 'scroll' && wanted !== 'address'
					? holdScroll(previousBlocks, keptFocus)
					: null;

			terminal.setAttribute(SCREENS_ATTRIBUTE, 'measure');
			showAllBlocks(element);
			const blocks = outputBlocks(element);
			fitArt(element, blocks);
			const boxes = measureBlocks(element, blocks);
			// In fit mode a block shown has the size it has while every block is measured.
			const recordBlocks = (): void => {
				for (const block of blocks) {
					changes?.recordSize(block);
				}
			};
			const plan = planScreens(boxes, outputHeight(element), (screen) => {
				showScreen(element, blocks, screen);
				return outputOverflow(element);
			});
			showAllBlocks(element);
			if (plan.mode === 'fit') {
				recordBlocks();
			}
			terminal.setAttribute(SCREENS_ATTRIBUTE, plan.mode);
			if (plan.mode === 'scroll') {
				// A scroll bar beside the document can make the output narrower than measured.
				fitArtWidth(blocks);
			}
			reachScrollingArt(blocks);
			if (plan.mode === 'scroll') {
				recordBlocks();
			}
			changes?.recordSize(element);
			const main = terminal.querySelector('main');
			if (main !== null) {
				changes?.recordSize(main);
			}
			const kept = new Set(blocks);
			for (const block of previousBlocks) {
				if (!kept.has(block)) {
					changes?.forget(block);
				}
			}
			if (outputRef.current !== null && outputRef.current !== element) {
				changes?.forget(outputRef.current);
			}
			outputRef.current = element;
			blocksRef.current = blocks;
			planRef.current = plan;

			const shown = shownRef.current;
			const fragment = wanted === 'address' ? fragmentTarget(element, shown.hash) : null;
			let anchor: Element | null;
			if (wanted === 'last') {
				anchor = blocks.at(-1) ?? null;
			} else if (wanted === 'address') {
				const page = parsePageParameter(new URLSearchParams(shown.search).get('page')) - 1;
				anchor =
					fragment !== null && blockIndexOf(blocks, fragment) !== -1
						? fragment
						: plan.mode === 'fit'
							? (blocks[plan.screens[clampScreen(page, plan.screens.length)]?.start ?? 0] ?? null)
							: null;
			} else {
				anchor = blockIndexOf(blocks, focused) === -1 ? anchorRef.current : focused;
			}
			if (wanted !== 'keep') {
				anchorRef.current = anchor;
			}
			const anchorBlock = blockIndexOf(blocks, anchor);

			if (plan.mode === 'scroll') {
				indexRef.current = 0;
				changes?.watchEnd(element, null);
				setState({ position: 1, count: 1, mode: 'scroll' });
				replacePageParameter(shown, 1);
				const place = wanted === 'address' ? documentPlaceRef.current : undefined;
				if (place !== undefined) {
					window.scrollTo(0, place);
					keepFocusedElementOnDisplay(element, fragment);
				} else if (fragment !== null) {
					scrollToTop(fragment);
					if (documentLocationRef.current) {
						keepFocusedElementOnDisplay(element, fragment);
					}
				} else if (hold !== null) {
					restoreScroll(hold);
				} else if (previousMode === 'fit') {
					if (anchor !== null && anchorBlock > 0) {
						scrollToTop(anchor);
					}
					if (keptFocus !== null) {
						scrollOnDisplay(keptFocus);
					}
				}
			} else {
				const shownKey = lastShownRef.current?.key;
				if (shownKey !== undefined) {
					forgetPosition(shownKey);
				}
				present(
					anchorBlock === -1 ? indexRef.current : Math.max(0, screenOf(plan, anchorBlock)),
					wanted === 'address' && popWithinPageRef.current
						? { kind: 'display', preferred: fragment }
						: SCREEN_RULE,
				);
			}
			keepFocusOffOutput(element, fragment);
			if (
				fragment !== null &&
				!restoredRef.current &&
				(plan.mode === 'scroll' || anchor === fragment)
			) {
				focusUntilBlur(fragment);
			}
			changes?.settle();
			notePageFocus();
		},
		[notePageFocus, output, present, terminalRef],
	);

	// Splits again, at the next frame, after every change that can change the fit. Scrolling
	// notes the focused element and whether it is on the display, except while a split is due:
	// the browser then scrolls for the change that calls for it (a resize keeping its place).
	useLayoutEffect(() => {
		const terminal = terminalRef.current;
		if (terminal === null) {
			return;
		}
		let frame: number | null = null;
		const changes = watchLayoutChanges(terminal, () => {
			frame ??= requestAnimationFrame(() => {
				frame = null;
				layout('keep');
			});
		});
		changesRef.current = changes;
		const onScroll = (): void => {
			if (frame === null) {
				notePageFocus();
			}
		};
		window.addEventListener('scroll', onScroll, { passive: true });
		return () => {
			if (frame !== null) {
				cancelAnimationFrame(frame);
			}
			changes.disconnect();
			changesRef.current = null;
			window.removeEventListener('scroll', onScroll);
		};
	}, [layout, notePageFocus, terminalRef]);

	// Back and Forward within the page, and an entry that the browser has just created for a
	// fragment: once every layout effect has run, the place of the entry included
	// (`app/lib/scroll.ts`), focus that the visitor cannot see moves back onto the display. After
	// Back or Forward, the screen shown of a page split into screens has already applied the same
	// rule; a new entry has its fragment's target focused, when the fragment names an element of the
	// output.
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs for each new location only.
	useEffect(() => {
		const element = outputRef.current;
		if ((!popWithinPageRef.current && !createdWithinPageRef.current) || element === null) {
			return;
		}
		keepFocusOnDisplay(element, fragmentTarget(element, location.hash));
		notePageFocus();
	}, [location.key]);

	// Focus on something of another screen (Tab, a screen reader) shows that screen. Focus that
	// moves to another element of the page notes it and whether it is on the display; focus that
	// comes back to the element noted, as the browser gives it again when the window is focused
	// again, keeps the note, which only a scroll or a split changes: the change that calls for a
	// split may have taken the element off the display meanwhile.
	useEffect(() => {
		const terminal = terminalRef.current;
		if (terminal === null) {
			return;
		}
		const onFocusIn = (event: FocusEvent): void => {
			const target = event.target;
			const element = outputRef.current;
			if (
				target instanceof Element &&
				element !== null &&
				element.contains(target) &&
				target.closest(`[${HIDDEN_ATTRIBUTE}]`) !== null
			) {
				const index = screenOf(planRef.current, blockIndexOf(blocksRef.current, target));
				if (index !== -1) {
					show(index);
				}
			}
			if (target !== notedFocusRef.current?.element) {
				notePageFocus();
			}
		};
		terminal.addEventListener('focusin', onFocusIn);
		return () => {
			terminal.removeEventListener('focusin', onFocusIn);
		};
	}, [notePageFocus, show, terminalRef]);

	return useMemo(() => ({ state, layout, show }), [state, layout, show]);
}
