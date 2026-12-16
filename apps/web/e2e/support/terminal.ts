/**
 * Locators and helpers for the terminal of the website.
 */

import { expect, type Locator, type Page } from '@playwright/test';
import { SEED } from './seed.ts';

export const PROMPT = 'jonathan@about:~$';

/** Paths of every content page of the seed, project pages included. */
export const CONTENT_PATHS: readonly string[] = [
	...SEED.pages.map((entry) => entry.route),
	...SEED.projects.map((project) => `/projects/${project.slug}`),
];

/** The prompt line of the page, above its output. */
export function pagePrompt(page: Page): Locator {
	return page.locator('main > .prompt');
}

export function output(page: Page): Locator {
	return page.locator('main > .output');
}

/** The live region that announces page and screen changes. */
export function announcer(page: Page): Locator {
	return page.locator('[data-announcer]');
}

export function commandInput(page: Page): Locator {
	return page.getByRole('textbox', { name: SEED.labels.commandPlaceholder });
}

/** Widths, in CSS pixels, of the command field's text area and of its placeholder. */
interface PlaceholderFit {
	readonly field: number;
	/** The placeholder set on one line in the field's font, letter and word spacing. */
	readonly placeholder: number;
}

/** Layout units round box widths: a field this much narrower than its text still shows it whole. */
const ROUNDING_PX = 0.5;

/** Measures the room the command field gives its placeholder, and the room the placeholder needs. */
async function placeholderFit(page: Page): Promise<PlaceholderFit> {
	return page.locator('[data-command-input]').evaluate((input) => {
		if (!(input instanceof HTMLInputElement)) {
			throw new Error('the command field is not an input');
		}
		const style = getComputedStyle(input);
		const probe = document.createElement('span');
		probe.textContent = input.placeholder;
		probe.style.position = 'absolute';
		probe.style.visibility = 'hidden';
		probe.style.whiteSpace = 'pre';
		probe.style.fontFamily = style.fontFamily;
		probe.style.fontSize = style.fontSize;
		probe.style.fontStyle = style.fontStyle;
		probe.style.fontWeight = style.fontWeight;
		probe.style.letterSpacing = style.letterSpacing;
		probe.style.wordSpacing = style.wordSpacing;
		document.body.append(probe);
		const placeholder = probe.getBoundingClientRect().width;
		probe.remove();
		const edges = ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'] as const;
		const insets = edges.reduce((sum, edge) => sum + Number.parseFloat(style[edge]), 0);
		return { field: input.getBoundingClientRect().width - insets, placeholder };
	});
}

/** Expects the command field to be at least as wide as its placeholder. */
export async function expectWholePlaceholder(page: Page, label: string): Promise<void> {
	const fit = await placeholderFit(page);
	expect(fit.field, `width of the command field ${label}`).toBeGreaterThanOrEqual(
		fit.placeholder - ROUNDING_PX,
	);
}

export function statusBar(page: Page): Locator {
	return page.getByRole('contentinfo');
}

export function pagerPosition(page: Page): Locator {
	return page.locator('[data-pager-position]');
}

/** Waits until the application has hydrated and split the output into screens. */
export async function waitForTerminal(page: Page): Promise<void> {
	await expect(page.locator('.terminal')).toHaveAttribute('data-screens', /^(fit|scroll)$/);
}

/** What a page opened by `openUntouched` logs once its terminal is laid out. */
const TERMINAL_LAID_OUT = 'e2e: the terminal is laid out';

/**
 * Opens `path` and waits until the application has hydrated and split the
 * output into screens, as `waitForTerminal` does, without running anything in
 * the page: Playwright's evaluations and locator queries give the page user
 * activation, in Chromium, Firefox and WebKit alike, which a test of what the
 * visitor's own first input does must not. The page logs a message once its
 * terminal is laid out.
 */
export async function openUntouched(page: Page, path: string): Promise<void> {
	await page.addInitScript((message) => {
		const observer = new MutationObserver(() => {
			const mode = document.querySelector('.terminal')?.getAttribute('data-screens');
			if (mode === 'fit' || mode === 'scroll') {
				observer.disconnect();
				// biome-ignore lint/suspicious/noConsole: a console message reaches the test without the test running anything in the page.
				console.debug(message);
			}
		});
		observer.observe(document, {
			subtree: true,
			attributes: true,
			attributeFilter: ['data-screens'],
		});
	}, TERMINAL_LAID_OUT);
	const laidOut = page.waitForEvent('console', {
		predicate: (message) => message.text() === TERMINAL_LAID_OUT,
	});
	await page.goto(path);
	await laidOut;
}

/** A point of the viewport, in CSS pixels. */
export interface Point {
	readonly x: number;
	readonly y: number;
}

/**
 * The centre of the element `locate` finds on the page at `path`, measured in
 * another page of the same browser context, so that a page opened with
 * `openUntouched` can be tapped there without being queried.
 */
export async function centreOn(
	page: Page,
	path: string,
	locate: (page: Page) => Locator,
): Promise<Point> {
	const measuring = await page.context().newPage();
	try {
		await measuring.goto(path);
		await waitForTerminal(measuring);
		const box = await locate(measuring).boundingBox();
		if (box === null) {
			throw new Error(`nothing to measure on ${path}`);
		}
		return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
	} finally {
		await measuring.close();
	}
}

/**
 * Reads the layout of the output once the document has been parsed, as a
 * script of the page can. Firefox then scrolls to the target of the
 * address's fragment, and clears focus doing so, as the load event is
 * dispatched, on every load: what a test of focus moved before the page has
 * loaded needs to meet.
 */
export async function readLayoutWhenParsed(page: Page): Promise<void> {
	await page.addInitScript(() => {
		document.addEventListener('DOMContentLoaded', () => {
			document.querySelector('[data-output]')?.getBoundingClientRect();
		});
	});
}

/** Types `command` in the command line and runs it. */
export async function runCommand(page: Page, command: string): Promise<void> {
	const input = commandInput(page);
	await input.fill(command);
	await input.press('Enter');
}

/**
 * Waits until the page at `path` is shown, its prompt line reading `command`.
 * The address changes as soon as a link is followed or a command opens a
 * page, the page itself once its data has arrived: until then the terminal
 * shows the previous page, against which a command typed meanwhile runs, as
 * the visitor sees it. What a test does next on the new page waits for this.
 */
export async function expectPageShown(page: Page, path: string, command: string): Promise<void> {
	await expect(page).toHaveURL(path);
	await expect(pagePrompt(page)).toHaveText(`${PROMPT} ${command}`);
}

/** WCAG text-spacing overrides (success criterion 1.4.12), as a user style sheet adds them. */
export const TEXT_SPACING_CSS = `* { line-height: 1.5 !important; letter-spacing: 0.12em !important;
	word-spacing: 0.16em !important; }
p { margin-bottom: 2em !important; }`;

/** Waits a few frames: the output is split again one frame after a change. */
export async function nextFrames(page: Page): Promise<void> {
	await page.evaluate(async () => {
		for (let frame = 0; frame < 3; frame += 1) {
			await new Promise((resolve) => requestAnimationFrame(resolve));
		}
	});
}

/**
 * Whether focus is on the document, where the browser leaves it as it loads a
 * page, or on an element inside the window.
 */
export function focusOnDocumentOrDisplay(page: Page): Promise<boolean> {
	return page.evaluate(() => {
		const active = document.activeElement;
		if (active === null || active === document.body) {
			return true;
		}
		const box = active.getBoundingClientRect();
		return box.bottom > 0 && box.top < window.innerHeight;
	});
}

/** Checks that focus is on an element the visitor can see: not the document, not a hidden screen. */
export async function expectFocusVisible(page: Page, label: string): Promise<void> {
	const focus = await page.evaluate(() => {
		const active = document.activeElement;
		return {
			onDocument: active === null || active === document.body,
			hidden: active?.closest('[data-screen-hidden]') !== null,
		};
	});
	expect(focus.onDocument, `${label}: focus is not on the document`).toBe(false);
	expect(focus.hidden, `${label}: focus is not on a hidden screen`).toBe(false);
	await expect(page.locator(':focus'), label).toBeInViewport({ ratio: 0.9 });
}

/**
 * Waits until focus is on something the visitor can see: an element that is
 * not the document, not on a hidden screen, and inside the window.
 */
export async function expectFocusOnDisplay(page: Page, label: string): Promise<void> {
	await expect
		.poll(
			() =>
				page.evaluate(() => {
					const active = document.activeElement;
					return (
						active !== null &&
						active !== document.body &&
						active.closest('[data-screen-hidden]') === null
					);
				}),
			{ message: `${label}: focus is on an element of the screen shown` },
		)
		.toBe(true);
	await expect(page.locator(':focus'), `${label}: focus is on the display`).toBeInViewport();
}

/**
 * Presses Tab and expects focus to go on in reading order from the element
 * that has it, to an element the visitor can see: one after it in the
 * document, or inside it.
 */
export async function expectTabGoesOn(page: Page, label: string): Promise<void> {
	const from = await page.evaluateHandle(() => document.activeElement);
	await page.keyboard.press('Tab');
	const onward = await from.evaluate((element) => {
		const active = document.activeElement;
		return (
			element !== null &&
			active !== null &&
			active !== document.body &&
			(element.compareDocumentPosition(active) &
				(Node.DOCUMENT_POSITION_FOLLOWING | Node.DOCUMENT_POSITION_CONTAINED_BY)) !==
				0
		);
	});
	expect(onward, `${label}: Tab goes on from there`).toBe(true);
	await expectFocusVisible(page, `${label}, after Tab`);
}
