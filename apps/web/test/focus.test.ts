// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	focusUntilBlur,
	handFocus,
	handFocusFrom,
	keepFocusedElementOnDisplay,
	keepFocusOffOutput,
	keepFocusOnDisplay,
	keepFocusOnScreen,
	onDisplay,
	setTabStop,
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

describe('setTabStop', () => {
	/** A box between two links, as rendered with `tabindex`. */
	function boxBetweenLinks(tabIndex: string | null): {
		box: HTMLElement;
		before: HTMLElement;
		after: HTMLElement;
	} {
		document.body.innerHTML =
			'<a href="/a">a</a><div role="img" aria-label="box"></div><a href="/b">b</a>';
		const [before, after] = document.querySelectorAll('a');
		const box = document.querySelector<HTMLElement>('div');
		if (before === undefined || after === undefined || box === null) {
			throw new Error('the page is incomplete');
		}
		if (tabIndex !== null) {
			box.setAttribute('tabindex', tabIndex);
		}
		return { box, before, after };
	}

	it('puts an element in the Tab order', () => {
		for (const tabIndex of [null, '-1', '0']) {
			const { box } = boxBetweenLinks(tabIndex);
			setTabStop(box, true);
			expect(box.getAttribute('tabindex'), `from ${tabIndex}`).toBe('0');
		}
	});

	it('takes an element out of the Tab order', () => {
		const { box } = boxBetweenLinks('0');
		setTabStop(box, false);
		expect(box.hasAttribute('tabindex')).toBe(false);
	});

	it('lets a focused element keep focus until it loses it', () => {
		const { box, after } = boxBetweenLinks('0');
		box.focus();
		setTabStop(box, false);
		expect(document.activeElement).toBe(box);
		expect(box.getAttribute('tabindex')).toBe('-1');
		after.focus();
		expect(box.hasAttribute('tabindex')).toBe(false);
	});

	it('keeps an element put back in the Tab order before it loses focus there', () => {
		const { box, after } = boxBetweenLinks('0');
		box.focus();
		setTabStop(box, false);
		setTabStop(box, true);
		after.focus();
		expect(box.getAttribute('tabindex')).toBe('0');
	});

	it('leaves an element out of the Tab order as it is', () => {
		const { box, before } = boxBetweenLinks(null);
		setTabStop(box, false);
		expect(box.hasAttribute('tabindex')).toBe(false);
		focusUntilBlur(box);
		setTabStop(box, false);
		expect(box.getAttribute('tabindex')).toBe('-1');
		before.focus();
		expect(box.hasAttribute('tabindex')).toBe(false);
	});
});

describe('focusUntilBlur', () => {
	it('focuses an element that does not take focus until it loses focus', () => {
		document.body.innerHTML = '<section id="terms"><h2>Terms</h2></section><a href="/a">a</a>';
		const section = document.querySelector<HTMLElement>('section');
		const link = document.querySelector('a');
		if (section === null || link === null) {
			throw new Error('the page is incomplete');
		}
		focusUntilBlur(section);
		expect(document.activeElement).toBe(section);
		expect(section.getAttribute('tabindex')).toBe('-1');
		link.focus();
		expect(section.hasAttribute('tabindex')).toBe(false);
	});

	it('leaves a tabindex given meanwhile when the element loses focus', () => {
		document.body.innerHTML = '<section id="terms"><h2>Terms</h2></section><a href="/a">a</a>';
		const section = document.querySelector<HTMLElement>('section');
		const link = document.querySelector('a');
		if (section === null || link === null) {
			throw new Error('the page is incomplete');
		}
		focusUntilBlur(section);
		section.setAttribute('tabindex', '0');
		link.focus();
		expect(section.getAttribute('tabindex')).toBe('0');
	});

	it('keeps the tabindex of an element that has one', () => {
		document.body.innerHTML = '<main tabindex="-1"></main>';
		const main = document.querySelector<HTMLElement>('main');
		if (main === null) {
			throw new Error('the page has no main');
		}
		focusUntilBlur(main);
		expect(document.activeElement).toBe(main);
		main.blur();
		expect(main.getAttribute('tabindex')).toBe('-1');
	});

	it('leaves an element that cannot take focus as it was', () => {
		document.body.innerHTML = '<div inert=""><section id="terms"></section></div>';
		const section = document.querySelector<HTMLElement>('section');
		if (section === null) {
			throw new Error('the page has no section');
		}
		const focus = vi.spyOn(section, 'focus').mockImplementation(() => {});
		focusUntilBlur(section);
		expect(focus).toHaveBeenCalledWith({ preventScroll: true });
		expect(document.activeElement).not.toBe(section);
		expect(section.hasAttribute('tabindex')).toBe(false);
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

/**
 * A page that scrolls: an output of three blocks, the first above the window,
 * the second and third in it, a section holding the third, and a field
 * outside the output.
 */
function scrolledOutput(): {
	output: HTMLElement;
	blocks: HTMLElement[];
	section: HTMLElement;
	field: HTMLElement;
} {
	const output = document.createElement('div');
	output.innerHTML = `
		<p data-block=""><a href="/a">above</a></p>
		<p data-block="">on the display</p>
		<section id="terms"><h2 data-block="">Terms</h2></section>`;
	const field = document.createElement('input');
	document.body.append(output, field);
	const blocks = Array.from(output.querySelectorAll<HTMLElement>('[data-block]'));
	const section = output.querySelector('section');
	if (blocks.length !== 3 || section === null) {
		throw new Error('the output is incomplete');
	}
	const tops = [-200, 40, 120];
	blocks.forEach((block, index) => {
		vi.spyOn(block, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, tops[index], 100, 20));
	});
	vi.spyOn(section, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 120, 100, 20));
	const link = output.querySelector('a');
	if (link !== null) {
		vi.spyOn(link, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, -200, 100, 20));
	}
	return { output, blocks, section, field };
}

describe('keepFocusOnDisplay', () => {
	it('moves focus on the document to the element preferred when it is on the display', () => {
		const { output, section } = scrolledOutput();
		keepFocusOnDisplay(output, section);
		expect(document.activeElement).toBe(section);
		expect(section.getAttribute('tabindex')).toBe('-1');
	});

	it('moves focus off the display to the first block on the display', () => {
		const { output, blocks, section } = scrolledOutput();
		const link = output.querySelector('a');
		link?.focus();
		expect(document.activeElement).toBe(link);
		vi.spyOn(section, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, -400, 100, 20));
		keepFocusOnDisplay(output, section);
		expect(document.activeElement).toBe(blocks[1]);
	});

	it('moves focus on a hidden screen, and never to a hidden block', () => {
		const { output, blocks } = scrolledOutput();
		blocks[1]?.setAttribute(HIDDEN_ATTRIBUTE, '');
		blocks[0]?.setAttribute('tabindex', '0');
		blocks[0]?.setAttribute(HIDDEN_ATTRIBUTE, '');
		blocks[0]?.focus();
		keepFocusOnDisplay(output, null);
		expect(document.activeElement).toBe(blocks[2]);
	});

	it('moves focus outside the output off the display, as on a link of the menu below the window', () => {
		const { output, section, field } = scrolledOutput();
		vi.spyOn(field, 'getBoundingClientRect').mockReturnValue(
			new DOMRect(0, window.innerHeight + 100, 100, 20),
		);
		field.focus();
		keepFocusOnDisplay(output, section);
		expect(document.activeElement).toBe(section);
	});

	it('leaves focus the visitor can see, in the output or outside it', () => {
		const { output, blocks, section, field } = scrolledOutput();
		vi.spyOn(field, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 300, 100, 20));
		field.focus();
		keepFocusOnDisplay(output, section);
		expect(document.activeElement).toBe(field);
		blocks[1]?.setAttribute('tabindex', '0');
		blocks[1]?.focus();
		keepFocusOnDisplay(output, section);
		expect(document.activeElement).toBe(blocks[1]);
	});
});

describe('keepFocusedElementOnDisplay', () => {
	it('moves focus on an element of the page off the display to the element preferred', () => {
		const { output, section, field } = scrolledOutput();
		vi.spyOn(field, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, -500, 100, 20));
		field.focus();
		keepFocusedElementOnDisplay(output, section);
		expect(document.activeElement).toBe(section);
		expect(section.getAttribute('tabindex')).toBe('-1');
	});

	it('moves focus off the display to the first block on the display when the element preferred is not on it', () => {
		const { output, blocks, section } = scrolledOutput();
		const link = output.querySelector('a');
		link?.focus();
		vi.spyOn(section, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, -400, 100, 20));
		keepFocusedElementOnDisplay(output, section);
		expect(document.activeElement).toBe(blocks[1]);
	});

	it('leaves focus on the document, and focus the visitor can see', () => {
		const { output, section, field } = scrolledOutput();
		keepFocusedElementOnDisplay(output, section);
		expect(document.activeElement).toBe(document.body);
		vi.spyOn(field, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 300, 100, 20));
		field.focus();
		keepFocusedElementOnDisplay(output, section);
		expect(document.activeElement).toBe(field);
	});
});

describe('keepFocusOffOutput', () => {
	/** The output of `scrolledOutput`, focused as a browser focuses an element that scrolls. */
	function focusedOutput(): ReturnType<typeof scrolledOutput> {
		const page = scrolledOutput();
		page.output.tabIndex = 0;
		page.output.focus();
		page.output.removeAttribute('tabindex');
		return page;
	}

	it('moves focus on the output to the element preferred when it is on the display', () => {
		const { output, section } = focusedOutput();
		expect(document.activeElement).toBe(output);
		keepFocusOffOutput(output, section);
		expect(document.activeElement).toBe(section);
		expect(section.getAttribute('tabindex')).toBe('-1');
	});

	it('moves focus on the output to the first block on the display otherwise', () => {
		const { output, blocks, section } = focusedOutput();
		vi.spyOn(section, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, -400, 100, 20));
		keepFocusOffOutput(output, section);
		expect(document.activeElement).toBe(blocks[1]);
	});

	it('moves focus on the output to the first block on the display with no element preferred', () => {
		const { output, blocks } = focusedOutput();
		keepFocusOffOutput(output, null);
		expect(document.activeElement).toBe(blocks[1]);
		expect(blocks[1]?.getAttribute('tabindex')).toBe('-1');
	});

	it('leaves focus on an element of the output, elsewhere and on the document', () => {
		const { output, section, field } = scrolledOutput();
		keepFocusOffOutput(output, section);
		expect(document.activeElement).toBe(document.body);
		output.querySelector('a')?.focus();
		keepFocusOffOutput(output, section);
		expect(document.activeElement).toBe(output.querySelector('a'));
		field.focus();
		keepFocusOffOutput(output, section);
		expect(document.activeElement).toBe(field);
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
