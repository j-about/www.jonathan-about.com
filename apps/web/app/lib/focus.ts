/**
 * Focus rule of the terminal: focus stays on something the visitor can see,
 * and never falls back to the document.
 *
 * - When a screen change hides the focused element, focus moves to the first
 *   block of the screen shown (`keepFocusOnScreen`). Every screen change goes
 *   through `app/lib/use-screens.ts`, which applies this rule after showing a
 *   screen: a command printed from a button of the log, the output split
 *   again after a resize, a zoom, a font or a style change, Page Down. The
 *   block takes focus for that moment only (`tabindex="-1"` until it loses
 *   focus), so that Tab continues from the screen shown.
 * - A control that disappears when it is used first hands focus on
 *   (`handFocus`, `handFocusFrom`): a completion candidate to the command
 *   field; a button of the log whose command empties the output (`clear`) or
 *   the log (the page shown, opened again) to the main area, as a page change
 *   does.
 * - When the page scrolls instead of being split into screens, a split keeps
 *   the focused element on the display if it was there: the split
 *   (`app/lib/use-screens.ts`) holds it in the window, moved just enough to
 *   be inside it (`topOnDisplay`), in place of the block at the top of the
 *   window. Whether it was there (`onDisplay`) is noted after every split,
 *   focus change and scroll, but not for a scroll while a split is due: the
 *   change that calls for the split has caused it.
 *
 * Focus moves without scrolling: what receives it is already in view.
 */

import { HIDDEN_ATTRIBUTE, START_ATTRIBUTE } from './screens.ts';

/** Moves focus to `element` without scrolling. */
export function handFocus(element: HTMLElement | null): void {
	element?.focus({ preventScroll: true });
}

/**
 * Moves focus to `to` when it is in `part`, which is about to be emptied, so
 * that it does not fall back to the document.
 */
export function handFocusFrom(part: Element | null, to: HTMLElement | null): void {
	const active = document.activeElement;
	if (part !== null && active !== null && part.contains(active)) {
		handFocus(to);
	}
}

/** Focuses `block`, which takes focus until it loses it. */
function focusBlock(block: HTMLElement): void {
	if (!block.hasAttribute('tabindex')) {
		block.setAttribute('tabindex', '-1');
		block.addEventListener(
			'blur',
			() => {
				block.removeAttribute('tabindex');
			},
			{ once: true },
		);
	}
	handFocus(block);
}

/**
 * Moves focus to the first block of the screen shown when the focused
 * element is in `output` and hidden on another screen.
 */
export function keepFocusOnScreen(output: HTMLElement): void {
	const active = document.activeElement;
	if (
		!(active instanceof HTMLElement) ||
		!output.contains(active) ||
		active.closest(`[${HIDDEN_ATTRIBUTE}]`) === null
	) {
		return;
	}
	const start = output.querySelector<HTMLElement>(`[data-block][${START_ATTRIBUTE}]`);
	if (start !== null) {
		focusBlock(start);
	}
}

/** Whether some of `element` is inside the window. */
export function onDisplay(element: Element): boolean {
	const box = element.getBoundingClientRect();
	return box.bottom > 0 && box.top < window.innerHeight;
}

/**
 * Top of `element` in the window once moved as little as possible to be on
 * the display: whole when it fits in the window, filling it otherwise.
 */
export function topOnDisplay(element: Element): number {
	const box = element.getBoundingClientRect();
	const room = window.innerHeight - box.height;
	return Math.min(Math.max(box.top, Math.min(0, room)), Math.max(0, room));
}
