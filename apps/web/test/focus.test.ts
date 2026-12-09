// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	handFocus,
	handFocusFrom,
	keepFocusOnScreen,
	onDisplay,
	topOnDisplay,
} from '../app/lib/focus.ts';
import { HIDDEN_ATTRIBUTE, START_ATTRIBUTE } from '../app/lib/screens.ts';

afterEach(() => {
	document.body.replaceChildren();
	vi.restoreAllMocks();
});

/** An output of two screens: the first hidden, the second shown. */
function twoScreens(): { output: HTMLElement; link: HTMLElement; start: HTMLElement } {
	const output = document.createElement('div');
	output.innerHTML = `
		<p data-block="" ${HIDDEN_ATTRIBUTE}=""><a href="/a">a</a></p>
		<p data-block="" ${START_ATTRIBUTE}="">second screen</p>
		<p data-block="">more</p>`;
	document.body.append(output);
	const link = output.querySelector('a');
	const start = output.querySelector<HTMLElement>(`[${START_ATTRIBUTE}]`);
	if (link === null || start === null) {
		throw new Error('the output is incomplete');
	}
	return { output, link, start };
}

describe('keepFocusOnScreen', () => {
	it('moves focus from a hidden screen to the first block of the screen shown', () => {
		const { output, link, start } = twoScreens();
		link.focus();
		keepFocusOnScreen(output);
		expect(document.activeElement).toBe(start);
		expect(start.getAttribute('tabindex')).toBe('-1');
		link.focus();
		expect(start.hasAttribute('tabindex')).toBe(false);
	});

	it('leaves focus that is on the screen shown or outside the output', () => {
		const { output, start } = twoScreens();
		const field = document.createElement('input');
		document.body.append(field);
		field.focus();
		keepFocusOnScreen(output);
		expect(document.activeElement).toBe(field);
		start.setAttribute('tabindex', '0');
		start.focus();
		keepFocusOnScreen(output);
		expect(document.activeElement).toBe(start);
		expect(start.getAttribute('tabindex')).toBe('0');
	});
});

describe('handFocus', () => {
	it('moves focus to the element given', () => {
		const field = document.createElement('input');
		document.body.append(field);
		handFocus(field);
		expect(document.activeElement).toBe(field);
		handFocus(null);
		expect(document.activeElement).toBe(field);
	});
});

describe('handFocusFrom', () => {
	it('moves focus out of a part about to be emptied, and only from it', () => {
		const part = document.createElement('div');
		part.innerHTML = '<button type="button">clear</button>';
		const main = document.createElement('main');
		main.tabIndex = -1;
		const field = document.createElement('input');
		document.body.append(main, part, field);
		const button = part.querySelector('button');
		button?.focus();
		handFocusFrom(part, main);
		expect(document.activeElement).toBe(main);
		field.focus();
		handFocusFrom(part, main);
		expect(document.activeElement).toBe(field);
		handFocusFrom(null, main);
		expect(document.activeElement).toBe(field);
	});
});

/** An element laid out `height` pixels high, its top `top` pixels from the top of the window. */
function laidOut(top: number, height: number): HTMLElement {
	const element = document.createElement('a');
	document.body.append(element);
	vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, top, 100, height));
	return element;
}

describe('onDisplay', () => {
	it('tells whether some of the element is inside the window', () => {
		const height = window.innerHeight;
		expect(onDisplay(laidOut(-20, 10))).toBe(false);
		expect(onDisplay(laidOut(-20, 20))).toBe(false);
		expect(onDisplay(laidOut(-5, 10))).toBe(true);
		expect(onDisplay(laidOut(height - 1, 10))).toBe(true);
		expect(onDisplay(laidOut(height, 10))).toBe(false);
	});
});

describe('topOnDisplay', () => {
	it('moves an element that fits in the window just enough to be whole in it', () => {
		const height = window.innerHeight;
		expect(topOnDisplay(laidOut(-39, 16))).toBe(0);
		expect(topOnDisplay(laidOut(100, 16))).toBe(100);
		expect(topOnDisplay(laidOut(height + 50, 16))).toBe(height - 16);
	});

	it('moves an element taller than the window just enough to fill it', () => {
		const height = window.innerHeight;
		const tall = height + 300;
		expect(topOnDisplay(laidOut(-100, tall))).toBe(-100);
		expect(topOnDisplay(laidOut(50, tall))).toBe(0);
		expect(topOnDisplay(laidOut(-400, tall))).toBe(height - tall);
	});
});
