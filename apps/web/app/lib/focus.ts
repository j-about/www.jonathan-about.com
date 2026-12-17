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
 *   focus), so that Tab continues from the screen shown. The screen of an
 *   entry reached with Back or Forward follows the rule below instead.
 * - A link to a fragment of the page (the table of contents of `/legal`),
 *   followed on the client (`app/lib/fragment-links.ts`), moves focus to the
 *   fragment's target once its screen is shown or it is scrolled into view
 *   (`app/lib/use-screens.ts`), also when the address already names it: a
 *   browser focuses a fragment's target only when it takes focus, and
 *   otherwise moves focus to the document. The target takes focus until it
 *   loses it, as a block does. So does the target of a fragment that the
 *   browser navigates to itself, typed in the address bar. A fragment that
 *   the browser navigates to and that names nothing in the output (the skip
 *   link's, which names the main area, or a fragment typed that names
 *   nothing) shows the screen of the address, or leaves the page at the
 *   element named or at the top: focus that the browser has moved to the
 *   element named stays there, and focus that the visitor cannot see moves
 *   as after Back and Forward (`keepFocusOnDisplay`, below). A page loaded
 *   with a fragment shows its target and leaves focus where the browser puts
 *   it, the document included. When the page loaded scrolls instead of being
 *   split, it returns to the place kept for its entry after a reload, or
 *   after Back or Forward from another document, and otherwise scrolls to
 *   the fragment's target; focus on an element that this scroll takes off
 *   the display (where Tab had moved it, or where the inline script of
 *   `<head>` gave it back, in `app/lib/start.ts`) moves to the target if it
 *   is on the display, and otherwise to the first block on the display
 *   (`keepFocusedElementOnDisplay`).
 * - Until the first split, the output scrolls on its own, and a browser can
 *   let Tab focus it, as Firefox does for an element that scrolls. Once the
 *   page is split or the window scrolls, it no longer scrolls, and the
 *   browser would move focus on it to the document: focus moves to the
 *   fragment's target if it is on the display, and otherwise to the first
 *   block on the display (`keepFocusOffOutput`).
 * - Back and Forward within a page restore the screen or the place of the
 *   entry, and some browsers then move focus to the fragment's target, or to
 *   the document when it does not take focus. Once the place is restored (as
 *   the screen is shown, or once the page has scrolled back to it), focus
 *   that the visitor cannot see (on the document, on a hidden screen, off
 *   the display, in the output or outside it, as a link of the menu below
 *   the window) moves to the fragment's target if it is on the display, and
 *   otherwise to the first block on the display (`keepFocusOnDisplay`);
 *   focus the visitor can see stays where it is.
 * - A control that disappears when it is used first hands focus on
 *   (`handFocus`, `handFocusFrom`): a completion candidate to the command
 *   field; a button of the log whose command empties the output (`clear`) or
 *   the log (the page shown, opened again) to the main area, as a page change
 *   does.
 * - A split of the page for any change but a new location
 *   (`app/lib/use-screens.ts`) keeps the focused element of the page on the
 *   display if it was there before the change that calls for the split
 *   (`focusToKeep`): in the output or outside it (the skip link, a link of
 *   the menu, the command field, a button of the status bar), but not the
 *   main area, which holds the output and stays on the display with its
 *   blocks. A page split into screens has everything outside the output on
 *   the display, and shows the screen of the focused block, except after a
 *   command's output (first rule above). When the page scrolls instead, a
 *   page that already scrolled holds the focused element in the window,
 *   moved just enough to be inside it (`topOnDisplay`), in place of the
 *   block at the top of the window; a page that leaves its screens first
 *   scrolls to its anchor, then just enough to bring the focused element
 *   inside the window (`scrollOnDisplay`). Whether the focused element is on
 *   the display is noted (`noteFocus`) after every split and scroll, after
 *   Back and Forward within the page, and whenever focus moves to another
 *   element, but not for a scroll while a split is due, which the change
 *   that calls for the split has caused.
 *
 * Focus moves without scrolling: what receives it is already in view. The
 * inline script of `<head>` applies the same rule where it moves focus, as
 * the page loads and when it lays the page out without the application
 * (`app/lib/start.ts`).
 */

import { HIDDEN_ATTRIBUTE, outputBlocks, START_ATTRIBUTE } from './screens.ts';

/**
 * Id of the main area of every page (`TerminalFrame`): the target of the skip
 * link, and what takes focus when the gate or the intro ends and when a page
 * opens.
 */
export const CONTENT_ID = 'content';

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

/**
 * Focuses `element`, without scrolling; an element that does not take focus
 * takes it until it loses it (`tabindex="-1"`). An element that cannot take
 * focus at all (hidden, or under an `inert` ancestor) is left as it was.
 */
export function focusUntilBlur(element: HTMLElement): void {
	if (element.hasAttribute('tabindex')) {
		handFocus(element);
		return;
	}
	element.setAttribute('tabindex', '-1');
	handFocus(element);
	if (document.activeElement !== element) {
		element.removeAttribute('tabindex');
		return;
	}
	untilBlur(element);
}

/**
 * Removes `tabindex="-1"` from `element` once it loses focus, unless its
 * `tabindex` has changed meanwhile.
 */
function untilBlur(element: HTMLElement): void {
	element.addEventListener(
		'blur',
		() => {
			if (element.getAttribute('tabindex') === '-1') {
				element.removeAttribute('tabindex');
			}
		},
		{ once: true },
	);
}

/**
 * Puts `element` in the Tab order (`tabindex="0"`) or takes it out. Taken out
 * while it has focus, it keeps focus until it loses it (`tabindex="-1"`), so
 * that focus does not fall back to the document. An element out of the Tab
 * order is left as it is: without `tabindex`, or focused until it loses
 * focus (`focusUntilBlur`).
 */
export function setTabStop(element: HTMLElement, stop: boolean): void {
	const tabIndex = element.getAttribute('tabindex');
	if (stop) {
		if (tabIndex !== '0') {
			element.setAttribute('tabindex', '0');
		}
		return;
	}
	if (tabIndex !== '0') {
		return;
	}
	if (document.activeElement === element) {
		element.setAttribute('tabindex', '-1');
		untilBlur(element);
	} else {
		element.removeAttribute('tabindex');
	}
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
		focusUntilBlur(start);
	}
}

/** Whether some of `element` is inside the window. */
export function onDisplay(element: Element): boolean {
	const box = element.getBoundingClientRect();
	return box.bottom > 0 && box.top < window.innerHeight;
}

/** Whether `element` is on the display and not on a hidden screen. */
function seen(element: Element): boolean {
	return element.closest(`[${HIDDEN_ATTRIBUTE}]`) === null && onDisplay(element);
}

/**
 * Moves focus to `preferred` when it is on the display, and otherwise to the
 * first block of `output` on the display.
 */
function focusOnDisplay(output: HTMLElement, preferred: HTMLElement | null): void {
	const target =
		preferred !== null && seen(preferred) ? preferred : outputBlocks(output).find(seen);
	if (target !== undefined) {
		focusUntilBlur(target);
	}
}

/**
 * Moves focus that the visitor cannot see, on the document or on an element
 * of the page that is on a hidden screen or off the display (in `output` or
 * not: a link of the menu at the bottom of a page that scrolls), to
 * `preferred` when it is on the display, and otherwise to the first block of
 * `output` on the display.
 */
export function keepFocusOnDisplay(output: HTMLElement, preferred: HTMLElement | null): void {
	const active = document.activeElement;
	if (active === null || active === document.body || !seen(active)) {
		focusOnDisplay(output, preferred);
	}
}

/**
 * Moves focus that is on an element of the page the visitor cannot see, on
 * a hidden screen or off the display, to `preferred` when it is on the
 * display, and otherwise to the first block of `output` on the display.
 * Focus on the document stays there.
 */
export function keepFocusedElementOnDisplay(
	output: HTMLElement,
	preferred: HTMLElement | null,
): void {
	const active = document.activeElement;
	if (active !== null && active !== document.body && !seen(active)) {
		focusOnDisplay(output, preferred);
	}
}

/**
 * Moves focus on `output` itself, which no longer scrolls once the page is
 * split or the window scrolls, to `preferred` when it is on the display, and
 * otherwise to the first block of `output` on the display.
 */
export function keepFocusOffOutput(output: HTMLElement, preferred: HTMLElement | null): void {
	if (document.activeElement === output) {
		focusOnDisplay(output, preferred);
	}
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

/**
 * Scrolls the document just enough for `element` to be on the display:
 * whole in the window when it fits, filling it otherwise (`topOnDisplay`).
 */
export function scrollOnDisplay(element: Element): void {
	const shift = element.getBoundingClientRect().top - topOnDisplay(element);
	if (shift !== 0) {
		window.scrollBy(0, shift);
	}
}

/** The focused element of the page when last noted, and whether the visitor could see it. */
export interface NotedFocus {
	readonly element: Element;
	readonly shown: boolean;
}

/**
 * Notes the focused element of `page` and whether the visitor can see it (on
 * the display, not on a hidden screen); `null` while focus is on the
 * document or outside `page`.
 */
export function noteFocus(page: Element): NotedFocus | null {
	const active = document.activeElement;
	return active !== null && active !== page && page.contains(active)
		? { element: active, shown: seen(active) }
		: null;
}

/**
 * The element that a split keeps on the display: the focused element when it
 * was noted on the display (`noted`, taken before the change that calls for
 * the split) and still has focus, unless it holds `output` (the main area),
 * which the blocks of the output keep on the display.
 */
export function focusToKeep(noted: NotedFocus | null, output: Element): Element | null {
	const active = document.activeElement;
	return noted?.shown === true && active === noted.element && !active.contains(output)
		? active
		: null;
}
