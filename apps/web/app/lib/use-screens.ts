/**
 * Screens of the terminal in the browser (see `app/lib/screens.ts`): splits
 * the output of the page into screens, keeps the split in step with the
 * window, the fonts and the content, shows the screen asked for, and keeps
 * `?page=n` in the address bar.
 *
 * The terminal element carries `data-screens`: `fit` once the output is
 * split, `scroll` when a block cannot fit on a screen and the page scrolls
 * instead, and `measure` while the blocks are measured, which gives the
 * output the width it has once split. Without the attribute (before
 * hydration) the stylesheet lays the terminal out as in `fit` mode, so
 * splitting does not move anything on the first screen.
 *
 * Showing a screen changes the size of the blocks it hides and shows, so the
 * resize observer splits again only when the output area or a shown block
 * has a size other than the one measured, and does it at the next frame,
 * outside the observer's notifications.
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
import { useLocation } from 'react-router';
import {
	type Address,
	clampScreen,
	HIDDEN_ATTRIBUTE,
	measureBlocks,
	outputBlocks,
	pageAddress,
	parsePageParameter,
	planScreens,
	type ScreenPlan,
	screenOf,
	showAllBlocks,
	showScreen,
} from './screens.ts';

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
	/** The screen of the block shown first so far: resize, fonts, content. */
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

const INITIAL_STATE: ScreensState = { position: 1, count: 1, mode: 'fit' };

/** Writes screen `position` of the page at `shown` into the address's `?page`. */
function replacePageParameter(shown: Address, position: number): void {
	const next = pageAddress(window.location, shown, position);
	if (next !== null) {
		window.history.replaceState(window.history.state, '', next);
	}
}

function decodedFragment(hash: string): string {
	try {
		return decodeURIComponent(hash.slice(1));
	} catch {
		return '';
	}
}

/** Element named by the fragment `hash`, if it is in `output`. */
function fragmentTarget(output: HTMLElement, hash: string): Element | null {
	const id = decodedFragment(hash);
	if (id === '') {
		return null;
	}
	const target = document.getElementById(id);
	return target !== null && output.contains(target) ? target : null;
}

/** Index of the block holding `element`, or of the first block inside it. */
function blockIndexOf(blocks: readonly HTMLElement[], element: Element): number {
	const holder = element.closest('[data-block]');
	const block = holder ?? element.querySelector('[data-block]');
	return block instanceof HTMLElement ? blocks.indexOf(block) : -1;
}

/** Tolerance of size comparisons, in CSS pixels, for sub-pixel layout. */
const SIZE_EPSILON = 0.5;

interface Size {
	readonly width: number;
	readonly height: number;
}

function sizeOf(element: Element): Size {
	const box = element.getBoundingClientRect();
	return { width: box.width, height: box.height };
}

function sameSize(left: Size | undefined, right: Size): boolean {
	return (
		left !== undefined &&
		Math.abs(left.width - right.width) <= SIZE_EPSILON &&
		Math.abs(left.height - right.height) <= SIZE_EPSILON
	);
}

function sameBlocks(left: readonly HTMLElement[], right: readonly HTMLElement[]): boolean {
	return left.length === right.length && left.every((block, index) => block === right[index]);
}

export function useScreens(terminalRef: RefObject<HTMLElement | null>): Screens {
	const location = useLocation();
	/** The location shown, once committed. */
	const shownRef = useRef<Address>(location);
	const [state, setState] = useState<ScreensState>(INITIAL_STATE);
	const planRef = useRef<ScreenPlan>({ mode: 'fit', screens: [{ start: 0, end: 0 }] });
	const blocksRef = useRef<HTMLElement[]>([]);
	const outputRef = useRef<HTMLElement | null>(null);
	const indexRef = useRef(0);
	const observerRef = useRef<ResizeObserver | null>(null);
	/** Sizes of the output area and of every block when they were last measured. */
	const sizesRef = useRef(new WeakMap<Element, Size>());

	useLayoutEffect(() => {
		shownRef.current = location;
	}, [location]);

	const output = useCallback((): HTMLElement | null => {
		return terminalRef.current?.querySelector<HTMLElement>('[data-output]') ?? null;
	}, [terminalRef]);

	const show = useCallback((index: number): boolean => {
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
		setState({ position: next + 1, count: plan.screens.length, mode: 'fit' });
		replacePageParameter(shownRef.current, next + 1);
		return changed;
	}, []);

	const layout = useCallback(
		(target: ScreenTarget): void => {
			const terminal = terminalRef.current;
			const element = output();
			if (terminal === null || element === null) {
				return;
			}
			const previousBlocks = blocksRef.current;
			const previousPlan = planRef.current;
			const previousFirst =
				previousPlan.mode === 'fit'
					? previousBlocks[previousPlan.screens[indexRef.current]?.start ?? 0]
					: undefined;

			terminal.setAttribute('data-screens', 'measure');
			showAllBlocks(element);
			const blocks = outputBlocks(element);
			const plan = planScreens(measureBlocks(element, blocks), element.clientHeight);
			// A block shown in fit mode has the size it has while measured; in
			// scroll mode, the size it has once the page scrolls.
			const sizes = new WeakMap<Element, Size>();
			const recordBlocks = (): void => {
				for (const block of blocks) {
					sizes.set(block, sizeOf(block));
				}
			};
			if (plan.mode === 'fit') {
				recordBlocks();
			}
			terminal.setAttribute('data-screens', plan.mode);
			if (plan.mode === 'scroll') {
				recordBlocks();
			}
			const main = terminal.querySelector('main');
			if (main !== null) {
				sizes.set(main, sizeOf(main));
			}
			sizesRef.current = sizes;
			outputRef.current = element;
			blocksRef.current = blocks;
			planRef.current = plan;

			const observer = observerRef.current;
			if (observer !== null && !sameBlocks(previousBlocks, blocks)) {
				for (const block of previousBlocks) {
					observer.unobserve(block);
				}
				for (const block of blocks) {
					observer.observe(block);
				}
			}

			if (plan.mode === 'scroll') {
				indexRef.current = 0;
				setState({ position: 1, count: 1, mode: 'scroll' });
				replacePageParameter(shownRef.current, 1);
				return;
			}

			let index = 0;
			if (target === 'last') {
				index = plan.screens.length - 1;
			} else if (target === 'keep') {
				const kept = previousFirst === undefined ? -1 : blocks.indexOf(previousFirst);
				index = kept === -1 ? indexRef.current : Math.max(0, screenOf(plan, kept));
			} else {
				const shown = shownRef.current;
				const fragment = fragmentTarget(element, shown.hash);
				const fragmentBlock = fragment === null ? -1 : blockIndexOf(blocks, fragment);
				index =
					fragmentBlock === -1
						? parsePageParameter(new URLSearchParams(shown.search).get('page')) - 1
						: Math.max(0, screenOf(plan, fragmentBlock));
			}
			indexRef.current = clampScreen(index, plan.screens.length);
			show(indexRef.current);
		},
		[output, show, terminalRef],
	);

	// Splits again when the window, the fonts or the content change size.
	useEffect(() => {
		const terminal = terminalRef.current;
		if (terminal === null) {
			return;
		}
		let frame: number | null = null;
		const relayout = (): void => {
			if (frame === null) {
				frame = requestAnimationFrame(() => {
					frame = null;
					layout('keep');
				});
			}
		};
		const observer = new ResizeObserver((entries) => {
			const changed = entries.some(({ target }) => {
				if (target.closest(`[${HIDDEN_ATTRIBUTE}]`) !== null) {
					return false;
				}
				return !sameSize(sizesRef.current.get(target), sizeOf(target));
			});
			if (changed) {
				relayout();
			}
		});
		observerRef.current = observer;
		const main = terminal.querySelector('main');
		if (main !== null) {
			observer.observe(main);
		}
		for (const block of blocksRef.current) {
			observer.observe(block);
		}
		const mutations = new MutationObserver(relayout);
		if (main !== null) {
			mutations.observe(main, { childList: true, subtree: true, characterData: true });
		}
		const fonts = 'fonts' in document ? document.fonts : null;
		fonts?.addEventListener('loadingdone', relayout);
		window.addEventListener('resize', relayout);
		return () => {
			if (frame !== null) {
				cancelAnimationFrame(frame);
			}
			observer.disconnect();
			observerRef.current = null;
			mutations.disconnect();
			fonts?.removeEventListener('loadingdone', relayout);
			window.removeEventListener('resize', relayout);
		};
	}, [layout, terminalRef]);

	// Focus on something of another screen (Tab, a screen reader) shows that screen.
	useEffect(() => {
		const terminal = terminalRef.current;
		if (terminal === null) {
			return;
		}
		const onFocusIn = (event: FocusEvent): void => {
			const target = event.target;
			const element = outputRef.current;
			if (!(target instanceof Element) || element === null || !element.contains(target)) {
				return;
			}
			if (target.closest(`[${HIDDEN_ATTRIBUTE}]`) === null) {
				return;
			}
			const block = blockIndexOf(blocksRef.current, target);
			const index = screenOf(planRef.current, block);
			if (index !== -1) {
				show(index);
			}
		};
		terminal.addEventListener('focusin', onFocusIn);
		return () => {
			terminal.removeEventListener('focusin', onFocusIn);
		};
	}, [show, terminalRef]);

	return useMemo(() => ({ state, layout, show }), [state, layout, show]);
}
