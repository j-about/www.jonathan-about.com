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

/** Types `command` in the command line and runs it. */
export async function runCommand(page: Page, command: string): Promise<void> {
	const input = commandInput(page);
	await input.fill(command);
	await input.press('Enter');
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
