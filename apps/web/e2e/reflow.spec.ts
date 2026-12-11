/**
 * Reflow under WCAG text spacing on the smallest viewport (320x568): on every
 * page, laid out by the application, laid out by the inline script of
 * `<head>` when the application cannot start, and without JavaScript, nothing
 * scrolls sideways and nothing passes the edges of the window's column
 * (WCAG 1.4.10 and 1.4.12). And the width an ASCII logo of
 * `SMALLEST_VIEWPORT_COLUMNS` columns has there, on a page split into screens
 * and on a page that scrolls as a document.
 *
 * Chromium runs with classic scroll bars (Playwright hides them by default):
 * where the page scrolls as a document, its scroll bar takes 15 px of the
 * window's width. Firefox and WebKit draw overlay scroll bars in Playwright,
 * which take no width; Chromium does too with the phone's emulation.
 */

import {
	NARROW_FONT_SIZE_PX,
	NARROW_GUTTER_PX,
	SMALLEST_VIEWPORT,
	SMALLEST_VIEWPORT_COLUMNS,
} from '@jonathan-about/shared/terminal';
import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures.ts';
import { SEED } from './support/seed.ts';
import { failClientEntry, serveWithStyle, startFailed } from './support/start.ts';
import {
	CONTENT_PATHS,
	nextFrames,
	TEXT_SPACING_CSS,
	waitForTerminal,
} from './support/terminal.ts';

/** Every page of the website, and an address without one (the 404 page). */
const PATHS: readonly string[] = [...CONTENT_PATHS, '/nope'];

/**
 * The project's launch options, with the argument by which headless Chromium
 * hides scroll bars left out; the other browsers do not receive it.
 */
test.use({
	viewport: SMALLEST_VIEWPORT,
	launchOptions: async ({ launchOptions }, use) => {
		const ignored = launchOptions.ignoreDefaultArgs;
		await use({
			...launchOptions,
			ignoreDefaultArgs: ignored === true ? true : [...(ignored || []), '--hide-scrollbars'],
		});
	},
});

/** How the page holds its content sideways. */
interface SidewaysLayout {
	/** By how many pixels the document is wider than the window: what it scrolls sideways. */
	readonly page: number;
	/** By how many pixels the output's content is wider than the output. */
	readonly output: number;
	/** Width the window's scroll bar takes. */
	readonly scrollBar: number;
	/** Elements whose box passes an edge of the column they are in: the main area or the console. */
	readonly outside: readonly string[];
}

/**
 * Positions are multiples of the engines' layout units, 1/60 px in Firefox and
 * 1/64 px in Chromium and WebKit; Firefox reports them through single-precision
 * numbers, a few hundred-thousandths of a pixel off. A position snapped to
 * 1/960 px, a multiple of both units, loses that error and keeps every real
 * difference, which is a layout unit at least.
 */
const LAYOUT_GRID_PER_PX = 960;

function sidewaysLayout(page: Page): Promise<SidewaysLayout> {
	return page.evaluate((grid) => {
		const snap = (position: number): number => Math.round(position * grid) / grid;
		const root = document.documentElement;
		const output = document.querySelector('[data-output]');
		if (output === null) {
			throw new Error('the page has no output');
		}
		const outside: string[] = [];
		for (const column of Array.from(document.querySelectorAll('.screen, .console'))) {
			const box = column.getBoundingClientRect();
			const style = getComputedStyle(column);
			const start = box.left + Number.parseFloat(style.borderLeftWidth);
			const end = box.right - Number.parseFloat(style.borderRightWidth);
			const left = snap(start + Number.parseFloat(style.paddingLeft));
			const right = snap(end - Number.parseFloat(style.paddingRight));
			for (const element of Array.from(column.querySelectorAll('*'))) {
				// Out of sight: the blocks of other screens, text for screen readers only, and the
				// drawing of an ASCII logo, which scrolls in its box.
				if (element.closest('[data-screen-hidden], .visually-hidden, .ascii-logo > *') !== null) {
					continue;
				}
				const rect = element.getBoundingClientRect();
				if (rect.width === 0 && rect.height === 0) {
					continue;
				}
				if (snap(rect.left) < left || snap(rect.right) > right) {
					const name = `${element.tagName.toLowerCase()}.${element.className}`;
					outside.push(`${name} from ${rect.left} to ${rect.right}, column ${left} to ${right}`);
				}
			}
		}
		return {
			page: root.scrollWidth - root.clientWidth,
			output: output.scrollWidth - output.clientWidth,
			scrollBar: window.innerWidth - root.clientWidth,
			outside,
		};
	}, LAYOUT_GRID_PER_PX);
}

/** Expects nothing to scroll sideways or to pass the column; resolves with the scroll bar's width. */
async function expectReflow(page: Page, path: string, layout: string): Promise<number> {
	await expect.poll(() => page.evaluate(() => document.fonts.status)).toBe('loaded');
	const sideways = await sidewaysLayout(page);
	const label = `${path} ${layout}, with text spacing`;
	expect(sideways.page, `${label}: the page scrolls sideways`).toBeLessThanOrEqual(0);
	expect(sideways.output, `${label}: the output scrolls sideways`).toBeLessThanOrEqual(0);
	expect(sideways.outside, `${label}: boxes past the column`).toEqual([]);
	return sideways.scrollBar;
}

/**
 * Expects the scroll bars of the window to take room in desktop Chromium,
 * which runs with classic scroll bars, on a page that scrolls as a document.
 */
function expectClassicScrollBars(
	browserName: string,
	isMobile: boolean,
	scrollBars: readonly number[],
): void {
	if (browserName === 'chromium' && !isMobile) {
		expect(Math.max(...scrollBars), 'the width of a classic scroll bar').toBeGreaterThan(0);
	}
}

test.describe('reflow under text spacing at 320x568', () => {
	test('laid out by the application, every page', async ({ page }) => {
		for (const path of PATHS) {
			await page.goto(path);
			await waitForTerminal(page);
			await page.addStyleTag({ content: TEXT_SPACING_CSS });
			await nextFrames(page);
			await waitForTerminal(page);
			await expectReflow(page, path, 'laid out by the application');
		}
	});

	test('laid out by the inline script when the application cannot start, every page', async ({
		page,
		browserName,
		isMobile,
	}) => {
		await failClientEntry(page);
		const scrollBars: number[] = [];
		for (const path of PATHS) {
			await page.goto(path);
			await expect.poll(() => startFailed(page)).toBe(true);
			await page.addStyleTag({ content: TEXT_SPACING_CSS });
			scrollBars.push(await expectReflow(page, path, 'without the application'));
		}
		expectClassicScrollBars(browserName, isMobile, scrollBars);
	});

	test.describe('without JavaScript', () => {
		test.use({ javaScriptEnabled: false });

		test('every page', async ({ page, browserName, isMobile }) => {
			const scrollBars: number[] = [];
			for (const path of PATHS) {
				await serveWithStyle(page, path, TEXT_SPACING_CSS);
				await page.goto(path);
				await expect(page.locator('.terminal')).not.toHaveAttribute('data-screens');
				scrollBars.push(await expectReflow(page, path, 'without JavaScript'));
			}
			expectClassicScrollBars(browserName, isMobile, scrollBars);
		});
	});
});

/** The page of a project with an ASCII logo. */
function logoPath(): string {
	const project = SEED.projects.find((candidate) => candidate.asciiLogo !== null);
	if (project === undefined) {
		throw new Error('the seed has no project with a logo');
	}
	return `/projects/${project.slug}`;
}

/** Rows of the drawing on a page laid out without the application: the page scrolls then. */
const DOCUMENT_LOGO_ROWS = 18;

/** How wide an ASCII logo is drawn, and the room it has. */
interface LogoWidth {
	readonly fontSize: number;
	/** Width of the drawing's glyphs. */
	readonly width: number;
	readonly boxWidth: number;
	/** By how many pixels the box's scroll area is wider than the box: what it scrolls. */
	readonly scrolls: number;
	/** Width the window's scroll bar takes. */
	readonly scrollBar: number;
}

/** Draws `rows` rows of `columns` columns as the logo and measures it. */
async function drawLogo(page: Page, columns: number, rows: number): Promise<LogoWidth> {
	await page.locator('.ascii-logo pre').evaluate(
		(art, size) => {
			art.textContent = Array.from({ length: size.rows }, () => '#'.repeat(size.columns)).join(
				'\n',
			);
			art.style.setProperty('--ascii-columns', String(size.columns));
			art.style.setProperty('--ascii-rows', String(size.rows));
		},
		{ columns, rows },
	);
	await nextFrames(page);
	return page.locator('.ascii-logo').evaluate((box) => {
		const art = box.querySelector('pre');
		if (art === null) {
			throw new Error('the logo has no art');
		}
		const drawing = document.createRange();
		drawing.selectNodeContents(art);
		return {
			fontSize: Number.parseFloat(getComputedStyle(art).fontSize),
			width: drawing.getBoundingClientRect().width,
			boxWidth: box.getBoundingClientRect().width,
			scrolls: box.scrollWidth - box.clientWidth,
			scrollBar: window.innerWidth - document.documentElement.clientWidth,
		};
	});
}

test.describe(`an ASCII logo of ${SMALLEST_VIEWPORT_COLUMNS} columns at 320x568`, () => {
	test('is drawn at the text size on a page split into screens, which shows no scroll bar', async ({
		page,
	}) => {
		await page.goto(logoPath());
		await waitForTerminal(page);
		await expect(page.locator('.terminal')).toHaveAttribute('data-screens', 'fit');
		const logo = await drawLogo(page, SMALLEST_VIEWPORT_COLUMNS, 1);
		expect(logo.scrollBar, 'no scroll bar beside a split page').toBe(0);
		expect(logo.boxWidth, 'the box between the gutters').toBe(
			SMALLEST_VIEWPORT.width - 2 * NARROW_GUTTER_PX,
		);
		expect(logo.fontSize, 'drawn at the text size').toBe(NARROW_FONT_SIZE_PX);
		expect(logo.width, 'the drawing within its box').toBeLessThanOrEqual(logo.boxWidth);
	});

	test('is drawn whole on a page that scrolls as a document, smaller beside a classic scroll bar', async ({
		page,
		browserName,
		isMobile,
	}) => {
		await failClientEntry(page);
		await page.goto(logoPath());
		await expect.poll(() => startFailed(page)).toBe(true);
		const logo = await drawLogo(page, SMALLEST_VIEWPORT_COLUMNS, DOCUMENT_LOGO_ROWS);
		expect(logo.boxWidth, 'the box between the gutters, beside the scroll bar').toBe(
			SMALLEST_VIEWPORT.width - logo.scrollBar - 2 * NARROW_GUTTER_PX,
		);
		expect(logo.scrolls, 'nothing to scroll in the box').toBeLessThanOrEqual(0);
		expect(logo.width, 'the drawing within its box').toBeLessThanOrEqual(logo.boxWidth);
		if (logo.scrollBar > 0) {
			expect(logo.fontSize, 'drawn smaller beside the scroll bar').toBeLessThan(
				NARROW_FONT_SIZE_PX,
			);
		} else {
			expect(logo.fontSize, 'drawn at the text size').toBe(NARROW_FONT_SIZE_PX);
		}
		expectClassicScrollBars(browserName, isMobile, [logo.scrollBar]);
	});
});
