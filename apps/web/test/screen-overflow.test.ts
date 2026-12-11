// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { HIDDEN_ATTRIBUTE, outputHeight, outputOverflow } from '../app/lib/screens.ts';

afterEach(() => {
	vi.restoreAllMocks();
	document.body.replaceChildren();
});

/** Places `element` from `top` to `bottom`, in the coordinates of the window. */
function place(element: Element, top: number, bottom: number): void {
	vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(
		new DOMRect(0, top, 304, bottom - top),
	);
}

/**
 * An output area from 50 to 406.5 px in the window, whose scroll sizes read
 * `scrollHeight` and 357, as the browser rounds them, with `html` in it.
 */
function output(html: string, scrollHeight = 357): HTMLElement {
	const element = document.createElement('div');
	element.innerHTML = html;
	document.body.append(element);
	place(element, 50, 406.5);
	Object.defineProperty(element, 'clientHeight', { value: 357, configurable: true });
	Object.defineProperty(element, 'scrollHeight', { value: scrollHeight, configurable: true });
	return element;
}

/** The element of `root` that `selector` finds; the test fails without one. */
function find(root: HTMLElement, selector: string): HTMLElement {
	const element = root.querySelector<HTMLElement>(selector);
	expect(element).not.toBeNull();
	return element ?? root;
}

describe('outputHeight', () => {
	it('measures the area with its fraction of a pixel, less its borders', () => {
		const area = output('');
		expect(outputHeight(area)).toBe(356.5);
		area.style.borderTop = '1px solid';
		area.style.borderBottom = '2px solid';
		expect(outputHeight(area)).toBe(353.5);
	});
});

describe('outputOverflow', () => {
	it('counts an overflow of a fraction of a pixel that the rounded scroll sizes hide', () => {
		const area = output('<p id="last"></p>');
		place(find(area, '#last'), 380, 407);
		expect(outputOverflow(area)).toBe(0.5);
	});

	it('finds no overflow when the content ends at the bottom of the area', () => {
		const area = output('<p id="last"></p>');
		place(find(area, '#last'), 380, 406.5);
		expect(outputOverflow(area)).toBe(0);
	});

	it('ends the content at the lowest bottom margin, then the bottom padding of the area', () => {
		const area = output('<div id="block"><p id="child" style="margin-bottom: 8px"></p></div>');
		area.style.paddingBottom = '4px';
		place(find(area, '#block'), 300, 400);
		// The margin of the block's last child collapses through the block: no box shows it.
		place(find(area, '#child'), 360, 400);
		expect(outputOverflow(area)).toBe(400 + 8 + 4 - 406.5);
	});

	it('ignores the bottom margin of an inline box', () => {
		const area = output(
			'<p id="line"><span id="word" style="display: inline; margin-bottom: 40px"></span></p>',
		);
		place(find(area, '#line'), 380, 400);
		place(find(area, '#word'), 380, 400);
		expect(outputOverflow(area)).toBe(0);
	});

	it('ignores the blocks of the other screens and what they hold', () => {
		const area = output(
			`<p id="shown"></p><section ${HIDDEN_ATTRIBUTE}><p id="hidden"></p></section>`,
		);
		place(find(area, '#shown'), 60, 100);
		place(find(area, '#hidden'), 900, 950);
		expect(outputOverflow(area)).toBe(0);
	});

	it('counts the rounded scroll sizes, for what no box shows', () => {
		const area = output('<p id="last"></p>', 360);
		place(find(area, '#last'), 60, 100);
		expect(outputOverflow(area)).toBe(3);
	});
});
