/**
 * Screens of the terminal in the browser (see `app/lib/screens.ts`): splits
 * the output of the page into screens, keeps the split in step with the
 * window, the fonts and the content, shows the screen asked for, and keeps
 * `?page=n` in the address bar.
 *
 * The terminal element carries `data-screens`: `fit` once the output is
 * split, `scroll` when a block cannot fit on a screen and the page scrolls
 * instead. Without the attribute (before hydration) the stylesheet lays the
 * terminal out as in `fit` mode, so splitting does not move anything on the
 * first screen.
 */

import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
	clampScreen,
	HIDDEN_ATTRIBUTE,
	measureBlocks,
	outputBlocks,
	parsePageParameter,
	planScreens,
	type ScreenPlan,
	screenOf,
	showAllBlocks,
	showScreen,
	withPageParameter,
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

function replacePageParameter(position: number): void {
	const { pathname, search, hash } = window.location;
	const next = withPageParameter(search, position);
	if (next !== search) {
		window.history.replaceState(window.history.state, '', `${pathname}${next}${hash}`);
	}
}

/** Element named by the address's fragment, if it is in `output`. */
function fragmentTarget(output: HTMLElement): Element | null {
	const id = decodeURIComponent(window.location.hash.slice(1));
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

function sameBlocks(left: readonly HTMLElement[], right: readonly HTMLElement[]): boolean {
	return left.length === right.length && left.every((block, index) => block === right[index]);
}

export function useScreens(terminalRef: RefObject<HTMLElement | null>): Screens {
	const [state, setState] = useState<ScreensState>(INITIAL_STATE);
	const planRef = useRef<ScreenPlan>({ mode: 'fit', screens: [{ start: 0, end: 0 }] });
	const blocksRef = useRef<HTMLElement[]>([]);
	const outputRef = useRef<HTMLElement | null>(null);
	const indexRef = useRef(0);
	const observerRef = useRef<ResizeObserver | null>(null);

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
		replacePageParameter(next + 1);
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

			terminal.setAttribute('data-screens', 'fit');
			showAllBlocks(element);
			const blocks = outputBlocks(element);
			const plan = planScreens(measureBlocks(element, blocks), element.clientHeight);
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
				terminal.setAttribute('data-screens', 'scroll');
				indexRef.current = 0;
				setState({ position: 1, count: 1, mode: 'scroll' });
				replacePageParameter(1);
				return;
			}

			let index = 0;
			if (target === 'last') {
				index = plan.screens.length - 1;
			} else if (target === 'keep') {
				const kept = previousFirst === undefined ? -1 : blocks.indexOf(previousFirst);
				index = kept === -1 ? indexRef.current : Math.max(0, screenOf(plan, kept));
			} else {
				const fragment = fragmentTarget(element);
				const fragmentBlock = fragment === null ? -1 : blockIndexOf(blocks, fragment);
				index =
					fragmentBlock === -1
						? parsePageParameter(new URLSearchParams(window.location.search).get('page')) - 1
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
		const relayout = (): void => layout('keep');
		const observer = new ResizeObserver(relayout);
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
		return () => {
			observer.disconnect();
			observerRef.current = null;
			mutations.disconnect();
			fonts?.removeEventListener('loadingdone', relayout);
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
