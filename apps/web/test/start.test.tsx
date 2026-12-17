// @vitest-environment happy-dom

import { cleanup, render } from '@testing-library/react';
import { type ReactNode, useLayoutEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ASCII_ART_BLOCK } from '../app/lib/art-fit.ts';
import { CONTENT_ID } from '../app/lib/focus.ts';
import { GATE_ATTRIBUTE, GATE_SCRIPT } from '../app/lib/gate.ts';
import { HIDDEN_ATTRIBUTE, SCREENS_ATTRIBUTE, TERMINAL_CLASS } from '../app/lib/screens.ts';
import {
	ApplicationStart,
	markApplicationStarted,
	START_SCRIPT,
	START_TIMEOUT_MS,
} from '../app/lib/start.ts';

/** Runs `code`, an inline script of `<head>`, as the browser does, in the document's global scope. */
function runInlineScript(code: string): void {
	new Function(code)();
}

/**
 * Leaves the document as before the inline script ran: its listeners stay on
 * the window, so its state is marked started, which makes them leave the page
 * alone.
 */
function retireStartScript(): void {
	if (window.jaStart !== undefined) {
		window.jaStart.started = true;
	}
	Reflect.deleteProperty(window, 'jaStart');
}

/** Path of the client entry of the page rendered by `renderPage`. */
const ENTRY = '/assets/entry.client-test.js';

/** Path of a module the client entry imports, which the page preloads. */
const IMPORTED = '/assets/chunk-test.js';

/** Id of a section of the page rendered by `renderPage`, which a fragment can name. */
const SECTION_ID = 'section';

interface RenderedPage {
	readonly terminal: HTMLElement;
	readonly output: HTMLElement;
	readonly blocks: readonly HTMLElement[];
	readonly section: HTMLElement;
	readonly link: HTMLAnchorElement;
	readonly entry: HTMLScriptElement;
	readonly preload: HTMLLinkElement;
	readonly image: HTMLImageElement;
	readonly classic: HTMLScriptElement;
}

/**
 * A page without the gate, as the server renders it: the terminal, its main
 * area and output of three blocks, the last a section a fragment can name,
 * the client entry and the preload of a module it imports, with an image and
 * a classic script standing for the other resources of the document.
 */
function renderPage(): RenderedPage {
	document.head.insertAdjacentHTML('beforeend', `<link rel="modulepreload" href="${IMPORTED}">`);
	document.body.replaceChildren();
	document.body.insertAdjacentHTML(
		'beforeend',
		`<div class="${TERMINAL_CLASS}">
			<main id="${CONTENT_ID}" tabindex="-1">
				<div class="output" data-output="">
					<h1 data-block="">page</h1>
					<p data-block=""><a href="/legal">legal</a></p>
					<section id="${SECTION_ID}" data-block=""></section>
				</div>
			</main>
		</div>
		<img alt="" src="/media/logo.png">
		<script src="https://consent.cookiebot.com/uc.js"></script>
		<script type="module" src="${ENTRY}" async></script>`,
	);
	const find = <T extends Element>(selector: string, type: new () => T): T => {
		const element = document.querySelector(selector);
		if (!(element instanceof type)) {
			throw new Error(`the page has no ${selector}`);
		}
		return element;
	};
	const output = find('[data-output]', HTMLElement);
	return {
		terminal: find(`.${TERMINAL_CLASS}`, HTMLElement),
		output,
		blocks: Array.from(output.querySelectorAll<HTMLElement>('[data-block]')),
		section: find(`#${SECTION_ID}`, HTMLElement),
		link: find('a', HTMLAnchorElement),
		entry: find('script[type="module"]', HTMLScriptElement),
		preload: find('link[rel="modulepreload"]', HTMLLinkElement),
		image: find('img', HTMLImageElement),
		classic: find('script:not([type])', HTMLScriptElement),
	};
}

/** Reports an uncaught error thrown by the code of `filename`, as a browser does. */
function throwFrom(filename: string): void {
	window.dispatchEvent(new ErrorEvent('error', { message: 'Uncaught Error', filename }));
}

/** Fires an `error` event at `element`, as a browser does when the resource fails to load. */
function failToLoad(element: HTMLElement): void {
	element.dispatchEvent(new Event('error'));
}

/** What the visitor gets: how the page is laid out, where focus is, what the script found. */
interface Shown {
	readonly layout: string | null;
	readonly focus: Element | null;
	readonly failed: boolean;
}

function shown(): Shown {
	return {
		layout: document.querySelector(`.${TERMINAL_CLASS}`)?.getAttribute(SCREENS_ATTRIBUTE) ?? null,
		focus: document.activeElement,
		failed: window.jaStart?.failed ?? false,
	};
}

/** The page laid out by the stylesheet for the application, the application expected. */
function waiting(): Shown {
	return { layout: null, focus: document.body, failed: false };
}

/** The page laid out as without scripting, focus left where it was. */
function fallen(): Shown {
	return { layout: 'scroll', focus: document.body, failed: true };
}

/** Records the elements scrolled into view, with the layout of the page at that moment. */
function recordScrolls(
	elements: readonly HTMLElement[],
): { element: string; layout: string | null }[] {
	const scrolls: { element: string; layout: string | null }[] = [];
	for (const element of elements) {
		vi.spyOn(element, 'scrollIntoView').mockImplementation(() => {
			scrolls.push({ element: element.tagName.toLowerCase(), layout: shown().layout });
		});
	}
	return scrolls;
}

/** Places `element` at `top` and `bottom` in the window. */
function placeAt(element: HTMLElement, top: number, bottom: number): void {
	vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(
		DOMRect.fromRect({ x: 0, y: top, width: 100, height: bottom - top }),
	);
}

describe('START_SCRIPT', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		runInlineScript(START_SCRIPT);
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
		retireStartScript();
		window.location.hash = '';
		document.head.querySelectorAll('link[rel="modulepreload"]').forEach((link) => {
			link.remove();
		});
		document.body.replaceChildren();
	});

	it('leaves the page to the application, which has not started yet', () => {
		renderPage();
		expect(window.jaStart).toMatchObject({ started: false, failed: false });
		expect(shown()).toEqual(waiting());
	});

	it('lays the page out as without scripting when the client entry fails to load', () => {
		const { entry } = renderPage();
		failToLoad(entry);
		expect(shown()).toEqual(fallen());
	});

	it('does the same when the code of the client entry or of a module it imports throws', () => {
		const sources: Record<string, (page: RenderedPage) => string> = {
			'the client entry': ({ entry }) => entry.src,
			'a module it imports': ({ preload }) => preload.href,
		};
		for (const [source, url] of Object.entries(sources)) {
			throwFrom(url(renderPage()));
			expect(shown(), source).toEqual(fallen());
			retireStartScript();
			runInlineScript(START_SCRIPT);
		}
	});

	it('leaves the errors of other resources and of other scripts to the page', () => {
		const { image, classic } = renderPage();
		failToLoad(image);
		failToLoad(classic);
		throwFrom('https://consent.cookiebot.com/uc.js');
		throwFrom(window.location.href);
		throwFrom('');
		expect(shown()).toEqual(waiting());
	});

	it(`does the same when the application has not started ${START_TIMEOUT_MS} ms after load`, () => {
		renderPage();
		vi.advanceTimersByTime(START_TIMEOUT_MS);
		expect(shown(), 'the delay starts at the load event').toEqual(waiting());
		window.dispatchEvent(new Event('load'));
		vi.advanceTimersByTime(START_TIMEOUT_MS - 1);
		expect(shown()).toEqual(waiting());
		vi.advanceTimersByTime(1);
		expect(shown()).toEqual(fallen());
	});

	it('leaves the page to the application once it has started', () => {
		const { entry } = renderPage();
		window.dispatchEvent(new Event('load'));
		markApplicationStarted();
		vi.advanceTimersByTime(START_TIMEOUT_MS);
		failToLoad(entry);
		throwFrom(entry.src);
		expect(window.jaStart).toMatchObject({ started: true, failed: false });
		expect(shown()).toEqual(waiting());
	});

	it('lays the page out once, and leaves focus where it is on the display', () => {
		const { entry, link, blocks } = renderPage();
		for (const element of [link, ...blocks]) {
			placeAt(element, 40, 60);
		}
		link.focus();
		const scrolls = recordScrolls(blocks);
		const onFail = vi.fn(window.jaStart?.onFail);
		if (window.jaStart !== undefined) {
			window.jaStart.onFail = onFail;
		}
		failToLoad(entry);
		window.dispatchEvent(new Event('load'));
		vi.advanceTimersByTime(START_TIMEOUT_MS);
		throwFrom(entry.src);
		expect(onFail).toHaveBeenCalledTimes(1);
		expect(shown()).toEqual({ ...fallen(), focus: link });
		expect(scrolls).toEqual([]);
	});

	it('scrolls the target of the fragment into view once the page is laid out as a document', () => {
		window.location.hash = `#${SECTION_ID}`;
		const { entry, output, blocks } = renderPage();
		Object.defineProperty(output, 'scrollTop', { value: 40, configurable: true });
		const scrolls = recordScrolls(blocks);
		failToLoad(entry);
		expect(shown()).toEqual(fallen());
		expect(scrolls).toEqual([{ element: 'section', layout: 'scroll' }]);
	});

	it('scrolls once the document has loaded, when it fails before', () => {
		window.location.hash = `#${SECTION_ID}`;
		vi.spyOn(document, 'readyState', 'get').mockReturnValue('interactive');
		const { entry, blocks } = renderPage();
		const scrolls = recordScrolls(blocks);
		failToLoad(entry);
		expect(shown()).toEqual(fallen());
		expect(scrolls, 'before the load event').toEqual([]);
		window.dispatchEvent(new Event('load'));
		expect(scrolls).toEqual([{ element: 'section', layout: 'scroll' }]);
	});

	it('keeps the block at the top of a scrolled output at the top of the window', () => {
		const { entry, output, blocks } = renderPage();
		const [heading, paragraph, section] = blocks;
		if (heading === undefined || paragraph === undefined || section === undefined) {
			throw new Error('the page has three blocks');
		}
		Object.defineProperty(output, 'scrollTop', { value: 40, configurable: true });
		placeAt(output, 50, 700);
		placeAt(heading, 10, 50);
		placeAt(paragraph, 70, 110);
		placeAt(section, 130, 600);
		const scrolls = recordScrolls(blocks);
		failToLoad(entry);
		expect(shown()).toEqual(fallen());
		expect(scrolls).toEqual([{ element: 'p', layout: 'scroll' }]);
	});

	it('leaves the scroll position alone when the output has not been scrolled', () => {
		const { entry, blocks } = renderPage();
		const scrolls = recordScrolls(blocks);
		failToLoad(entry);
		expect(shown()).toEqual(fallen());
		expect(scrolls).toEqual([]);
	});

	it('moves focus off the output, which no longer scrolls, to the target of the fragment, until it loses it', () => {
		window.location.hash = `#${SECTION_ID}`;
		const { entry, output, blocks, section } = renderPage();
		for (const block of blocks) {
			placeAt(block, 40, 60);
		}
		placeAt(section, 300, 600);
		output.focus();
		const scrolls = recordScrolls([section]);
		const focus = vi.spyOn(section, 'focus');
		failToLoad(entry);
		expect(shown()).toEqual({ ...fallen(), focus: section });
		expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
		expect(scrolls, 'scrolled to the top of the window').toEqual([
			{ element: 'section', layout: 'scroll' },
		]);
		expect(section.getAttribute('tabindex'), 'while it has focus').toBe('-1');
		section.blur();
		expect(section.hasAttribute('tabindex'), 'once it has lost focus').toBe(false);
	});

	it('moves focus off the output to the block it keeps at the top, and else to the first block on the display', () => {
		const { entry, output, blocks } = renderPage();
		const [heading, paragraph, section] = blocks;
		if (heading === undefined || paragraph === undefined || section === undefined) {
			throw new Error('the page has three blocks');
		}
		placeAt(output, 50, 700);
		placeAt(heading, 60, 100);
		placeAt(paragraph, 120, 160);
		placeAt(section, 180, 600);
		output.focus();
		failToLoad(entry);
		expect(shown(), 'from the top of the output').toEqual({ ...fallen(), focus: heading });
		heading.blur();
		retireStartScript();
		runInlineScript(START_SCRIPT);
		Object.defineProperty(output, 'scrollTop', { value: 40, configurable: true });
		placeAt(heading, 10, 50);
		recordScrolls(blocks);
		output.focus();
		failToLoad(entry);
		expect(shown(), 'from a scrolled output').toEqual({ ...fallen(), focus: paragraph });
	});

	it('moves focus off the output to the first block on the display, and to the target once the page has loaded and scrolled to it', () => {
		window.location.hash = `#${SECTION_ID}`;
		vi.spyOn(document, 'readyState', 'get').mockReturnValue('interactive');
		const { entry, output, blocks, section } = renderPage();
		const [heading] = blocks;
		if (heading === undefined) {
			throw new Error('the page has three blocks');
		}
		placeAt(heading, 40, 60);
		placeAt(section, 900, 1000);
		vi.spyOn(section, 'scrollIntoView').mockImplementation(() => {
			placeAt(heading, -100, -80);
			placeAt(section, 0, 200);
		});
		output.focus();
		failToLoad(entry);
		expect(shown(), 'before the load event').toEqual({ ...fallen(), focus: heading });
		window.dispatchEvent(new Event('load'));
		expect(shown()).toEqual({ ...fallen(), focus: section });
		expect(heading.hasAttribute('tabindex'), 'once it has lost focus').toBe(false);
	});

	it('moves focus that the scroll to the target takes off the display to the target', () => {
		window.location.hash = `#${SECTION_ID}`;
		const { entry, link, section } = renderPage();
		placeAt(link, 300, 320);
		placeAt(section, 400, 600);
		vi.spyOn(section, 'scrollIntoView').mockImplementation(() => {
			placeAt(link, -100, -80);
			placeAt(section, 0, 200);
		});
		link.focus();
		failToLoad(entry);
		expect(shown()).toEqual({ ...fallen(), focus: section });
		expect(section.getAttribute('tabindex')).toBe('-1');
	});

	it('does so once the document has loaded, when it fails before', () => {
		window.location.hash = `#${SECTION_ID}`;
		vi.spyOn(document, 'readyState', 'get').mockReturnValue('interactive');
		const { entry, link, section } = renderPage();
		placeAt(link, 300, 320);
		placeAt(section, 400, 600);
		vi.spyOn(section, 'scrollIntoView').mockImplementation(() => {
			placeAt(link, -100, -80);
			placeAt(section, 0, 200);
		});
		link.focus();
		failToLoad(entry);
		expect(shown(), 'before the load event').toEqual({ ...fallen(), focus: link });
		window.dispatchEvent(new Event('load'));
		expect(shown()).toEqual({ ...fallen(), focus: section });
	});

	it('puts the ASCII logos back in the Tab order, as the server renders them', () => {
		const { entry, output } = renderPage();
		output.insertAdjacentHTML(
			'beforeend',
			`<div data-block="${ASCII_ART_BLOCK}" role="img" aria-label="one"><pre aria-hidden="true">a</pre></div>
			<div data-block="${ASCII_ART_BLOCK}" role="img" aria-label="two" tabindex="-1"><pre aria-hidden="true">b</pre></div>`,
		);
		failToLoad(entry);
		expect(shown()).toEqual(fallen());
		const logos = Array.from(output.querySelectorAll(`[data-block="${ASCII_ART_BLOCK}"]`));
		expect(logos.map((logo) => logo.getAttribute('tabindex'))).toEqual(['0', '0']);
		expect(output.querySelectorAll('pre[tabindex]')).toHaveLength(0);
	});
});

describe('START_SCRIPT when the browser clears focus as the page finishes loading', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		runInlineScript(START_SCRIPT);
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
		retireStartScript();
		window.location.hash = '';
		document.head.querySelectorAll('link[rel="modulepreload"]').forEach((link) => {
			link.remove();
		});
		document.body.replaceChildren();
	});

	/**
	 * Runs the next frame, then the tasks it queued: the fake clock runs a
	 * zero-delay timer that a timer queues 1 ms after it.
	 */
	function runFrame(): void {
		vi.advanceTimersToNextFrame();
		vi.advanceTimersByTime(1);
	}

	/** Fires the load event, then runs the tasks it queued, then the next frame. */
	function load(): void {
		window.dispatchEvent(new Event('load'));
		vi.advanceTimersByTime(0);
		runFrame();
	}

	/** Presses `key` in a task of its own, focus moving as `move` moves it. */
	function press(key: string, move: () => void = () => undefined): void {
		document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
		move();
		vi.advanceTimersByTime(0);
	}

	/** The page of `renderPage`, its main area, blocks and link on the display. */
	function renderShownPage(): RenderedPage & { readonly main: HTMLElement } {
		const page = renderPage();
		const main = page.terminal.querySelector('main');
		if (main === null) {
			throw new Error('the page has no main area');
		}
		for (const element of [main, page.link, ...page.blocks]) {
			placeAt(element, 40, 60);
		}
		return { ...page, main };
	}

	it('gives focus back, without scrolling, to the element that had it, in a task queued from the load event', () => {
		const { link } = renderShownPage();
		link.focus();
		const focus = vi.spyOn(link, 'focus');
		link.blur();
		window.dispatchEvent(new Event('load'));
		expect(document.activeElement, 'during the load event').toBe(document.body);
		vi.advanceTimersByTime(0);
		expect(document.activeElement).toBe(link);
		expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
	});

	it('gives focus back when the browser clears it at the next frame, after that task, in a task queued from that frame', () => {
		const { link } = renderShownPage();
		link.focus();
		// The scroll to the target of the fragment, at the start of the frame, before the frame's
		// animation frame callbacks.
		requestAnimationFrame(() => link.blur());
		const focus = vi.spyOn(link, 'focus');
		window.dispatchEvent(new Event('load'));
		vi.advanceTimersByTime(0);
		expect(document.activeElement, 'once the task queued from the load event has run').toBe(link);
		runFrame();
		expect(document.activeElement).toBe(link);
		expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
	});

	it('leaves focus where it is when something has taken it once the browser cleared it at that frame', () => {
		const { link, main } = renderShownPage();
		link.focus();
		requestAnimationFrame(() => link.blur());
		window.dispatchEvent(new Event('load'));
		vi.advanceTimersByTime(0);
		requestAnimationFrame(() => main.focus());
		runFrame();
		expect(document.activeElement).toBe(main);
	});

	it('leaves focus on the document when the browser clears it after the tasks of the load event and of the next frame', () => {
		const { link } = renderShownPage();
		link.focus();
		load();
		link.blur();
		runFrame();
		runFrame();
		expect(document.activeElement).toBe(document.body);
	});

	it('also when the browser has cleared it before the load event', () => {
		const { link } = renderShownPage();
		link.focus();
		link.blur();
		press('Shift');
		load();
		expect(document.activeElement).toBe(link);
	});

	it('gives focus back to the element a press moved it to, cleared before the task of the press ends', () => {
		const { link, main } = renderShownPage();
		document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
		link.focus();
		link.blur();
		load();
		expect(document.activeElement, 'after Tab').toBe(link);
		document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
		main.focus();
		main.blur();
		load();
		expect(document.activeElement, 'after a pointer press').toBe(main);
	});

	it('gives focus back after a key that moves no focus, cleared before the task of the key press ends', () => {
		const { link } = renderShownPage();
		link.focus();
		document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }));
		link.blur();
		load();
		expect(document.activeElement).toBe(link);
	});

	it('records that the visitor moved focus once a Tab focuses an element, not after a Tab that focuses nothing', () => {
		const { link } = renderShownPage();
		press('Tab');
		expect(window.jaStart?.focusMoved, 'after a Tab that focuses nothing').toBe(false);
		press('Tab', () => link.focus());
		expect(window.jaStart?.focusMoved, 'after a Tab that focuses an element').toBe(true);
	});

	it('leaves focus where it is when something has it', () => {
		const { link, main } = renderShownPage();
		link.focus();
		link.blur();
		main.focus();
		load();
		expect(document.activeElement).toBe(main);
	});

	it('leaves focus on the document when the visitor moved it there', () => {
		const { link } = renderShownPage();
		link.focus();
		document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
		link.blur();
		load();
		expect(document.activeElement, 'by a pointer pressed away from any control').toBe(
			document.body,
		);
		link.focus();
		press('Tab', () => link.blur());
		load();
		expect(document.activeElement, 'by Tab out of the page').toBe(document.body);
	});

	it('leaves focus on the document when the visitor pressed a pointer on it once the browser had cleared focus', () => {
		const { link } = renderShownPage();
		link.focus();
		link.blur();
		vi.advanceTimersByTime(0);
		document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
		vi.advanceTimersByTime(0);
		load();
		expect(document.activeElement).toBe(document.body);
	});

	it('focuses nothing that is no longer in the document, nor anything when nothing had focus', () => {
		const { link } = renderShownPage();
		load();
		expect(document.activeElement).toBe(document.body);
		link.focus();
		link.blur();
		link.remove();
		load();
		expect(document.activeElement).toBe(document.body);
	});

	it('gives focus to the target of the fragment, until it loses it, when the page has scrolled the element away from the display', () => {
		window.location.hash = `#${SECTION_ID}`;
		const { link, blocks, section } = renderShownPage();
		press('Tab', () => link.focus());
		link.blur();
		for (const block of blocks.slice(0, 2)) {
			placeAt(block, -260, -200);
		}
		placeAt(link, -230, -210);
		const focusLink = vi.spyOn(link, 'focus');
		const focusSection = vi.spyOn(section, 'focus');
		load();
		expect(document.activeElement).toBe(section);
		expect(focusLink).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
		expect(focusSection).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
		expect(section.getAttribute('tabindex'), 'while it has focus').toBe('-1');
		section.blur();
		expect(section.hasAttribute('tabindex'), 'once it has lost focus').toBe(false);
	});

	it('gives focus back to an element that is on the display only while it has focus, as a skip link', () => {
		window.location.hash = `#${SECTION_ID}`;
		const { link, section } = renderShownPage();
		vi.spyOn(link, 'getBoundingClientRect').mockImplementation(() =>
			DOMRect.fromRect({ x: 0, y: document.activeElement === link ? 16 : -160, height: 24 }),
		);
		press('Tab', () => link.focus());
		link.blur();
		const focusSection = vi.spyOn(section, 'focus');
		load();
		expect(document.activeElement).toBe(link);
		expect(focusSection).not.toHaveBeenCalled();
	});

	it('gives focus to the first block on the display, never to an element on a hidden screen, when the target of the fragment is not on the display either', () => {
		window.location.hash = `#${SECTION_ID}`;
		const { link, blocks, section } = renderShownPage();
		const [heading, paragraph] = blocks;
		if (heading === undefined || paragraph === undefined) {
			throw new Error('the page has three blocks');
		}
		link.focus();
		link.blur();
		paragraph.setAttribute(HIDDEN_ATTRIBUTE, '');
		section.setAttribute(HIDDEN_ATTRIBUTE, '');
		const focusLink = vi.spyOn(link, 'focus');
		load();
		expect(document.activeElement).toBe(heading);
		expect(heading.getAttribute('tabindex')).toBe('-1');
		expect(focusLink, 'which would show its screen').not.toHaveBeenCalled();
	});

	it('gives focus to the target of the fragment, and else to the first block on the display, when the element no longer takes focus', () => {
		const targets: Record<string, string> = { [`#${SECTION_ID}`]: SECTION_ID, '': 'heading' };
		for (const [hash, target] of Object.entries(targets)) {
			window.location.hash = hash;
			const { blocks, section } = renderShownPage();
			const [heading] = blocks;
			if (heading === undefined) {
				throw new Error('the page has three blocks');
			}
			// A block focused until it loses focus: once it has, it no longer takes focus.
			vi.spyOn(heading, 'focus').mockImplementation((options) => {
				if (heading.hasAttribute('tabindex')) {
					HTMLElement.prototype.focus.call(heading, options);
				}
			});
			heading.tabIndex = -1;
			heading.focus();
			heading.removeAttribute('tabindex');
			heading.blur();
			load();
			expect(document.activeElement, hash).toBe(target === SECTION_ID ? section : heading);
			expect(document.activeElement?.getAttribute('tabindex'), hash).toBe('-1');
			vi.restoreAllMocks();
		}
	});

	it('leaves the target of the fragment, and else the first block on the display, as it was when it cannot take focus either', () => {
		const targets: Record<string, string> = { [`#${SECTION_ID}`]: SECTION_ID, '': 'heading' };
		for (const [hash, target] of Object.entries(targets)) {
			window.location.hash = hash;
			const { link, blocks, section } = renderShownPage();
			const [heading] = blocks;
			if (heading === undefined) {
				throw new Error('the page has three blocks');
			}
			link.focus();
			link.blur();
			// Hidden, as the page under the gate is: nothing of it takes focus.
			const [, focusSection, focusHeading] = [link, section, heading].map((element) =>
				vi.spyOn(element, 'focus').mockImplementation(() => undefined),
			);
			load();
			expect(target === SECTION_ID ? focusSection : focusHeading, hash).toHaveBeenCalledWith({
				preventScroll: true,
			});
			expect(document.activeElement, hash).toBe(document.body);
			expect(
				[section, heading].filter((element) => element.hasAttribute('tabindex')),
				hash,
			).toEqual([]);
			vi.restoreAllMocks();
		}
	});

	it('gives focus to nothing else when nothing of the page is on the display', () => {
		const { link, blocks } = renderShownPage();
		link.focus();
		link.blur();
		for (const element of [link, ...blocks]) {
			placeAt(element, 900, 920);
		}
		load();
		expect(document.activeElement).toBe(link);
		expect(blocks.filter((block) => block.hasAttribute('tabindex'))).toEqual([]);
	});
});

describe('START_SCRIPT with the gate script, after the intro was seen', () => {
	afterEach(() => {
		retireStartScript();
		document.body.replaceChildren();
		// biome-ignore lint/suspicious/noDocumentCookie: the inline script reads `document.cookie`.
		document.cookie = 'ja_intro=; Path=/; Max-Age=0';
	});

	it('lays the page out as without scripting when the application cannot start', () => {
		// biome-ignore lint/suspicious/noDocumentCookie: the inline script reads `document.cookie`.
		document.cookie = 'ja_intro=seen; Path=/';
		runInlineScript(`${START_SCRIPT}${GATE_SCRIPT}`);
		const { entry } = renderPage();
		expect(document.documentElement.hasAttribute(GATE_ATTRIBUTE)).toBe(false);
		failToLoad(entry);
		expect(shown()).toEqual(fallen());
	});
});

describe('ApplicationStart', () => {
	afterEach(() => {
		cleanup();
		retireStartScript();
	});

	it('marks the application started once the layout effects of its content have run', () => {
		runInlineScript(START_SCRIPT);
		const seen: boolean[] = [];
		function Content(): ReactNode {
			useLayoutEffect(() => {
				seen.push(window.jaStart?.started ?? true);
			}, []);
			return <p>page</p>;
		}
		render(
			<ApplicationStart>
				<Content />
			</ApplicationStart>,
		);
		expect(seen, 'not yet started in the layout effects of the content').toEqual([false]);
		expect(window.jaStart?.started).toBe(true);
	});

	it('renders its content without the inline script', () => {
		const { container } = render(
			<ApplicationStart>
				<p>page</p>
			</ApplicationStart>,
		);
		expect(container.textContent).toBe('page');
		expect(window.jaStart).toBeUndefined();
	});
});
