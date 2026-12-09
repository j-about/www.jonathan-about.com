/**
 * Changes of the page that can change how its output fits the screens, for
 * `app/lib/use-screens.ts`, which splits the output again on each of them:
 *
 * - sizes: the output area, `main` and every block shown
 *   (`ResizeObserver`), the window (`resize`);
 * - content: what is in `main` and its `class` and `style` attributes
 *   (`MutationObserver`);
 * - styles: style sheets and `style` elements added, changed or removed in
 *   the document, the `class` and `style` attributes of `html` and `body`
 *   (`MutationObserver`), a style sheet that finishes loading (`load`);
 * - fonts: a font that finishes loading (`loadingdone`);
 * - and, whatever the cause, the last block shown reaching past the bottom
 *   of the output area (`IntersectionObserver`), which also covers style
 *   changes that no event reports, such as rules added to a style sheet.
 *
 * Splitting changes the page itself: it shows and hides blocks, which
 * changes their sizes, and it sizes the ASCII logos. The sizes measured at
 * the last split (`recordSize`) are therefore compared with the new ones, a
 * hidden block's size is ignored, and `settle` drops the mutations the split
 * made.
 */

import { HIDDEN_ATTRIBUTE, OVERFLOW_TOLERANCE } from './screens.ts';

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

export interface LayoutChanges {
	/** Records the size of `element` as measured by the split, and watches it. */
	recordSize(element: Element): void;
	/** Stops watching the size of `element`. */
	forget(element: Element): void;
	/** Watches `block`, the last block shown in `output`, or nothing in scroll mode. */
	watchEnd(output: HTMLElement, block: HTMLElement | null): void;
	/** Drops the mutations made so far, by the split itself. */
	settle(): void;
	disconnect(): void;
}

/** Calls `onChange` for every change of `terminal` that can change how its output fits. */
export function watchLayoutChanges(terminal: HTMLElement, onChange: () => void): LayoutChanges {
	let sizes = new WeakMap<Element, Size>();
	let observed = new WeakSet<Element>();
	const resizes = new ResizeObserver((entries) => {
		const changed = entries.some(({ target }) => {
			if (target.closest(`[${HIDDEN_ATTRIBUTE}]`) !== null) {
				return false;
			}
			return !sameSize(sizes.get(target), sizeOf(target));
		});
		if (changed) {
			onChange();
		}
	});

	const mutations = new MutationObserver(onChange);
	const main = terminal.querySelector('main');
	if (main !== null) {
		mutations.observe(main, {
			childList: true,
			subtree: true,
			characterData: true,
			attributeFilter: ['class', 'style'],
		});
	}
	mutations.observe(document.head, {
		childList: true,
		subtree: true,
		characterData: true,
		attributeFilter: ['disabled', 'href', 'media', 'rel'],
	});
	mutations.observe(document.documentElement, {
		childList: true,
		attributeFilter: ['class', 'style'],
	});
	mutations.observe(document.body, { attributeFilter: ['class', 'style'] });

	let endRoot: HTMLElement | null = null;
	let endBlock: HTMLElement | null = null;
	let ends: IntersectionObserver | null = null;
	const onEnd = (entries: readonly IntersectionObserverEntry[]): void => {
		const overflows = entries.some(
			(entry) =>
				entry.target === endBlock &&
				entry.rootBounds !== null &&
				entry.boundingClientRect.bottom - entry.rootBounds.bottom > OVERFLOW_TOLERANCE,
		);
		if (overflows) {
			onChange();
		}
	};

	const onLoad = (event: Event): void => {
		if (event.target instanceof HTMLLinkElement && event.target.relList.contains('stylesheet')) {
			onChange();
		}
	};
	document.addEventListener('load', onLoad, true);
	const fonts = 'fonts' in document ? document.fonts : null;
	fonts?.addEventListener('loadingdone', onChange);
	window.addEventListener('resize', onChange);

	return {
		recordSize(element) {
			sizes.set(element, sizeOf(element));
			if (!observed.has(element)) {
				observed.add(element);
				resizes.observe(element);
			}
		},
		forget(element) {
			sizes.delete(element);
			observed.delete(element);
			resizes.unobserve(element);
		},
		watchEnd(output, block) {
			if (output !== endRoot) {
				ends?.disconnect();
				ends = new IntersectionObserver(onEnd, { root: output, threshold: 1 });
				endRoot = output;
				endBlock = null;
			}
			if (block === endBlock) {
				return;
			}
			if (endBlock !== null) {
				ends?.unobserve(endBlock);
			}
			endBlock = block;
			if (block !== null) {
				ends?.observe(block);
			}
		},
		settle() {
			mutations.takeRecords();
		},
		disconnect() {
			resizes.disconnect();
			mutations.disconnect();
			ends?.disconnect();
			sizes = new WeakMap();
			observed = new WeakSet();
			document.removeEventListener('load', onLoad, true);
			fonts?.removeEventListener('loadingdone', onChange);
			window.removeEventListener('resize', onChange);
		},
	};
}
