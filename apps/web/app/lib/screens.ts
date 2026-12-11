/**
 * Screens of the terminal: the output of a page split into parts that each
 * fit the output area, so that the terminal never scrolls.
 *
 * The server renders every block of the output (`data-block`, see
 * `components/Terminal.tsx`). In the browser, `measureBlocks` reads where each
 * block sits with every block shown, `planScreens` groups the blocks into
 * screens and checks each screen as the browser lays it out, and `showScreen`
 * hides the blocks of the other screens:
 *
 * - A block marked `data-keep-with-next` (a heading) always starts the same
 *   screen as the block that follows it, and blocks laid out side by side
 *   (the columns of a grid) stay together.
 * - Hidden blocks stay in the accessibility tree, visually hidden, so screen
 *   readers can read the whole page; focusing something on another screen
 *   shows that screen (`screenOf`).
 * - When a group of blocks does not fit on a screen on its own (large zoom,
 *   very small screens, user text-spacing overrides), the page is not split:
 *   it scrolls vertically and nothing is ever clipped.
 *
 * Layout places boxes at fractions of a pixel, while `clientHeight` and
 * `scrollHeight` round to whole pixels: an output area 356.5 px high reads
 * 357, and so does content that reaches 357 px, which the browser still lets
 * the area scroll by 0.5 px, and then makes a Tab stop (Chromium, Firefox).
 * Every measure of the split is therefore taken from the boxes themselves
 * (`getBoundingClientRect`), fractions included, and compared without
 * tolerance: a screen fits when its content ends at the bottom of the area or
 * above it.
 */

/** Vertical extent of a block, relative to the output area's content. */
export interface BlockBox {
	readonly top: number;
	readonly bottom: number;
	/**
	 * Bottom of the block's margin box, `bottom` when absent. A screen's last
	 * block keeps its bottom margin, which counts in the height of the screen.
	 */
	readonly marginBoxBottom?: number;
	/** Whether the block starts the same screen as the block after it. */
	readonly keepWithNext: boolean;
}

/** A screen: the blocks from `start` up to, not including, `end`. */
export interface Screen {
	readonly start: number;
	readonly end: number;
}

export type ScreenPlan =
	| { readonly mode: 'fit'; readonly screens: readonly Screen[] }
	/** A group of blocks is taller than the output area: the page scrolls. */
	| { readonly mode: 'scroll' };

/** Class of the terminal element, which carries `SCREENS_ATTRIBUTE`. */
export const TERMINAL_CLASS = 'terminal';

/**
 * Attribute of the terminal element that says how its output is laid out
 * (`app/lib/use-screens.ts`). With the `scroll` mode of a plan, the stylesheet
 * lays the page out as a document that scrolls, as without scripting.
 */
export const SCREENS_ATTRIBUTE = 'data-screens';

/** Attribute of a block or container hidden because it is on another screen. */
export const HIDDEN_ATTRIBUTE = 'data-screen-hidden';

/** Attribute of the first block of the visible screen and of its containers. */
export const START_ATTRIBUTE = 'data-screen-start';

/** Groups of consecutive blocks that must share a screen: `[start, end)` ranges. */
function groupBlocks(blocks: readonly BlockBox[]): Screen[] {
	const groups: Screen[] = [];
	let start = 0;
	let bottom = Number.NEGATIVE_INFINITY;
	for (let index = 0; index < blocks.length; index += 1) {
		const block = blocks[index];
		if (block === undefined) {
			continue;
		}
		const previous = blocks[index - 1];
		const sameRow = index > start && block.top < bottom;
		const keptWithPrevious = previous?.keepWithNext === true;
		if (index > start && !sameRow && !keptWithPrevious) {
			groups.push({ start, end: index });
			start = index;
			bottom = Number.NEGATIVE_INFINITY;
		}
		bottom = Math.max(bottom, block.bottom);
	}
	if (blocks.length > 0) {
		groups.push({ start, end: blocks.length });
	}
	return groups;
}

/** Bottom of the margin box of the lowest block of `group`. */
function bottomOf(blocks: readonly BlockBox[], group: Screen): number {
	let bottom = Number.NEGATIVE_INFINITY;
	for (let index = group.start; index < group.end; index += 1) {
		const block = blocks[index];
		bottom = Math.max(bottom, block?.marginBoxBottom ?? block?.bottom ?? bottom);
	}
	return bottom;
}

/**
 * The group of blocks that must share a screen with block `index` (see
 * `planScreens`) and its height, from the top of its first block to the
 * bottom of the margin box of its lowest; `null` when there is no such block.
 */
export function groupExtent(
	blocks: readonly BlockBox[],
	index: number,
): { readonly group: Screen; readonly height: number } | null {
	const group = groupBlocks(blocks).find((entry) => index >= entry.start && index < entry.end);
	const first = group === undefined ? undefined : blocks[group.start];
	if (group === undefined || first === undefined) {
		return null;
	}
	return { group, height: bottomOf(blocks, group) - first.top };
}

/**
 * Splits blocks into screens of at most `available` pixels. Each screen
 * takes as many whole groups as fit, from the top of its first block to the
 * bottom of the margin box of its last; a screen's first block loses its
 * top margin when it is shown.
 *
 * `overflowOf`, when given, shows a screen as the browser lays it out and
 * returns by how many pixels its content is taller than the output area. A
 * screen that overflows gives its last group to the next screen, and a group
 * that overflows on its own makes the page scroll. This counts what the
 * boxes do not show: the margin of a block's last child, which collapses
 * through the block, and spacing that user styles add.
 */
export function planScreens(
	blocks: readonly BlockBox[],
	available: number,
	overflowOf: (screen: Screen) => number = () => 0,
): ScreenPlan {
	if (blocks.length === 0) {
		return { mode: 'fit', screens: [{ start: 0, end: 0 }] };
	}
	const groups = groupBlocks(blocks);
	const screens: Screen[] = [];
	let first = 0;
	while (first < groups.length) {
		const firstGroup = groups[first];
		const top = firstGroup === undefined ? undefined : blocks[firstGroup.start]?.top;
		if (firstGroup === undefined || top === undefined) {
			break;
		}
		if (bottomOf(blocks, firstGroup) - top > available) {
			return { mode: 'scroll' };
		}
		let last = first;
		for (let next = groups[last + 1]; next !== undefined; next = groups[last + 1]) {
			if (bottomOf(blocks, next) - top > available) {
				break;
			}
			last += 1;
		}
		let screen = { start: firstGroup.start, end: groups[last]?.end ?? firstGroup.end };
		while (overflowOf(screen) > 0) {
			if (last === first) {
				return { mode: 'scroll' };
			}
			last -= 1;
			screen = { start: firstGroup.start, end: groups[last]?.end ?? firstGroup.end };
		}
		screens.push(screen);
		first = last + 1;
	}
	return { mode: 'fit', screens };
}

/** Index of the screen holding block `block`, or `-1`. */
export function screenOf(plan: ScreenPlan, block: number): number {
	if (plan.mode === 'scroll') {
		return -1;
	}
	return plan.screens.findIndex((screen) => block >= screen.start && block < screen.end);
}

/** `value` within `[0, count - 1]`. */
export function clampScreen(value: number, count: number): number {
	return Math.min(Math.max(0, Math.trunc(value)), Math.max(0, count - 1));
}

/** Screen number of a `page` search parameter (from 1), or 1 when absent or invalid. */
export function parsePageParameter(value: string | null): number {
	if (value === null || !/^[0-9]{1,6}$/.test(value)) {
		return 1;
	}
	return Math.max(1, Number(value));
}

/**
 * Announcement of the screen shown: `template` (`ui_screen_announcement`) with
 * every `{position}` and `{count}` replaced by the screen's number and the
 * number of screens.
 */
export function screenAnnouncement(template: string, position: number, count: number): string {
	return template.replaceAll('{position}', String(position)).replaceAll('{count}', String(count));
}

/** `search` with `page` set to `screen` (from 1), or removed for the first screen. */
export function withPageParameter(search: string, screen: number): string {
	const parameters = new URLSearchParams(search);
	if (screen <= 1) {
		parameters.delete('page');
	} else {
		parameters.set('page', String(screen));
	}
	const value = parameters.toString();
	return value === '' ? '' : `?${value}`;
}

/** Path, search and fragment of a location or of the address bar. */
export interface Address {
	readonly pathname: string;
	readonly search: string;
	readonly hash: string;
}

/**
 * The address showing screen `screen` of the page at `shown`, from the
 * current `address`; `null` when the address needs no change, or when it is
 * not the location shown but for its `page` (a navigation is pending: the
 * address already names the next page).
 */
export function pageAddress(address: Address, shown: Address, screen: number): string | null {
	if (
		address.pathname !== shown.pathname ||
		withPageParameter(address.search, 1) !== withPageParameter(shown.search, 1)
	) {
		return null;
	}
	const search = withPageParameter(address.search, screen);
	return search === address.search ? null : `${address.pathname}${search}${address.hash}`;
}

/** Blocks of `output`, in document order. */
export function outputBlocks(output: HTMLElement): HTMLElement[] {
	return Array.from(output.querySelectorAll<HTMLElement>('[data-block]'));
}

/** Shows every block of `output`, as before splitting. */
export function showAllBlocks(output: HTMLElement): void {
	for (const element of output.querySelectorAll(`[${HIDDEN_ATTRIBUTE}], [${START_ATTRIBUTE}]`)) {
		element.removeAttribute(HIDDEN_ATTRIBUTE);
		element.removeAttribute(START_ATTRIBUTE);
	}
}

/** A length of a computed style in CSS pixels, 0 when it is not one. */
function pixels(value: string): number {
	const length = Number.parseFloat(value);
	return Number.isFinite(length) ? length : 0;
}

/**
 * Height of the area of `output` that shows its content, in CSS pixels, with
 * its fraction of a pixel: the height of its box less its borders. The output
 * shows no scroll bar.
 */
export function outputHeight(output: HTMLElement): number {
	const style = getComputedStyle(output);
	return (
		output.getBoundingClientRect().height -
		pixels(style.borderTopWidth) -
		pixels(style.borderBottomWidth)
	);
}

/** Skips the blocks and containers of the other screens, and what they hold. */
const SHOWN_ELEMENTS: NodeFilter = {
	acceptNode: (node) =>
		node instanceof Element && node.hasAttribute(HIDDEN_ATTRIBUTE)
			? NodeFilter.FILTER_REJECT
			: NodeFilter.FILTER_ACCEPT,
};

/**
 * Bottom, in the coordinates of the window, of the margin box of `element`,
 * or `null` when it has no box. The bottom margin of an inline box takes no
 * room, and that of a block's last child collapses through the block: its
 * own margin box shows it.
 */
function marginBoxBottom(element: Element): number | null {
	if (element.getClientRects().length === 0) {
		return null;
	}
	const style = getComputedStyle(element);
	const margin = style.display === 'inline' ? 0 : Math.max(0, pixels(style.marginBottom));
	return element.getBoundingClientRect().bottom + margin;
}

/**
 * By how many pixels the content of `output` is taller than the output: what
 * a shown screen would scroll, fractions of a pixel included. The content
 * reaches the lowest bottom margin of the elements shown, and the output's
 * bottom padding comes after it. The rounded scroll sizes count too, for
 * what no element's box shows: they say the content is taller only when it
 * is, as rounding never puts a smaller length above a larger one.
 */
export function outputOverflow(output: HTMLElement): number {
	const style = getComputedStyle(output);
	const end = output.getBoundingClientRect().bottom - pixels(style.borderBottomWidth);
	let bottom = Number.NEGATIVE_INFINITY;
	const walker = document.createTreeWalker(output, NodeFilter.SHOW_ELEMENT, SHOWN_ELEMENTS);
	for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
		if (node instanceof Element) {
			bottom = Math.max(bottom, marginBoxBottom(node) ?? bottom);
		}
	}
	const rounded = output.scrollHeight - output.clientHeight;
	return Math.max(0, bottom + pixels(style.paddingBottom) - end, rounded);
}

/** Positions of `blocks` relative to the top of `output`'s content; every block must be shown. */
export function measureBlocks(output: HTMLElement, blocks: readonly HTMLElement[]): BlockBox[] {
	const origin = output.getBoundingClientRect().top - output.scrollTop;
	return blocks.map((block) => {
		const box = block.getBoundingClientRect();
		const margin = Number.parseFloat(getComputedStyle(block).marginBottom);
		return {
			top: box.top - origin,
			bottom: box.bottom - origin,
			marginBoxBottom: box.bottom - origin + (Number.isFinite(margin) ? Math.max(margin, 0) : 0),
			keepWithNext: block.hasAttribute('data-keep-with-next'),
		};
	});
}

/** Elements between `element` (excluded) and `root` (excluded). */
function containersOf(element: HTMLElement, root: HTMLElement): HTMLElement[] {
	const containers: HTMLElement[] = [];
	let parent = element.parentElement;
	while (parent !== null && parent !== root) {
		containers.push(parent);
		parent = parent.parentElement;
	}
	return containers;
}

/**
 * Shows the blocks of `screen` and hides the others, with the containers
 * that hold no visible block.
 */
export function showScreen(
	output: HTMLElement,
	blocks: readonly HTMLElement[],
	screen: Screen,
): void {
	showAllBlocks(output);
	const visibleContainers = new Set<HTMLElement>();
	blocks.forEach((block, index) => {
		if (index >= screen.start && index < screen.end) {
			for (const container of containersOf(block, output)) {
				visibleContainers.add(container);
			}
		}
	});
	blocks.forEach((block, index) => {
		if (index >= screen.start && index < screen.end) {
			return;
		}
		block.setAttribute(HIDDEN_ATTRIBUTE, '');
		for (const container of containersOf(block, output)) {
			if (!visibleContainers.has(container)) {
				container.setAttribute(HIDDEN_ATTRIBUTE, '');
			}
		}
	});
	const first = blocks[screen.start];
	if (first !== undefined) {
		first.setAttribute(START_ATTRIBUTE, '');
		for (const container of containersOf(first, output)) {
			container.setAttribute(START_ATTRIBUTE, '');
		}
	}
}
