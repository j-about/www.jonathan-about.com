// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from 'vitest';
import { ASCII_ART_BLOCK, reachScrollingArt } from '../app/lib/art-fit.ts';

afterEach(() => {
	document.body.replaceChildren();
});

/** Width of the logo boxes, in CSS pixels. */
const BOX_WIDTH = 304;

/**
 * A logo box as the server renders it, in the Tab order, with `overflow-x`
 * `overflow` and art `artWidth` pixels wide.
 */
function logo(overflow: string, artWidth: number): HTMLElement {
	const box = document.createElement('div');
	box.setAttribute('data-block', ASCII_ART_BLOCK);
	box.setAttribute('role', 'img');
	box.setAttribute('aria-label', 'project');
	box.setAttribute('tabindex', '0');
	box.style.overflowX = overflow;
	box.innerHTML = '<pre aria-hidden="true">art</pre>';
	Object.defineProperty(box, 'clientWidth', { value: BOX_WIDTH, configurable: true });
	Object.defineProperty(box, 'scrollWidth', {
		value: Math.max(BOX_WIDTH, artWidth),
		configurable: true,
	});
	document.body.append(box);
	return box;
}

function tabIndexes(blocks: readonly HTMLElement[]): (string | null)[] {
	return blocks.map((block) => block.getAttribute('tabindex'));
}

describe('reachScrollingArt', () => {
	it('keeps a logo whose box scrolls its art in the Tab order', () => {
		const logos = [logo('auto', BOX_WIDTH + 40), logo('scroll', BOX_WIDTH + 1)];
		reachScrollingArt(logos);
		expect(tabIndexes(logos)).toEqual(['0', '0']);
	});

	it('takes the logos that do not scroll out of the Tab order', () => {
		const logos = [logo('auto', BOX_WIDTH), logo('visible', BOX_WIDTH + 40)];
		reachScrollingArt(logos);
		expect(tabIndexes(logos)).toEqual([null, null]);
	});

	it('puts a logo back in the Tab order once it scrolls', () => {
		const box = logo('auto', BOX_WIDTH + 40);
		box.removeAttribute('tabindex');
		reachScrollingArt([box]);
		expect(box.getAttribute('tabindex')).toBe('0');
	});

	it('never gives the art, hidden from assistive technologies, a Tab stop', () => {
		const box = logo('auto', BOX_WIDTH + 40);
		reachScrollingArt([box]);
		expect(box.querySelector('pre')?.hasAttribute('tabindex')).toBe(false);
	});

	it('leaves the other blocks alone', () => {
		const paragraph = document.createElement('p');
		paragraph.setAttribute('data-block', '');
		paragraph.setAttribute('tabindex', '0');
		document.body.append(paragraph);
		reachScrollingArt([paragraph]);
		expect(paragraph.getAttribute('tabindex')).toBe('0');
	});
});
