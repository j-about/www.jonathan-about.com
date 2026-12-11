/**
 * Labels the website keeps on one line, at the longest values Directus
 * accepts, on the smallest viewport (320x568): each label shows whole inside
 * its button, the button inside the window, on one line without text spacing,
 * and nothing scrolls sideways with or without it (WCAG 1.4.10 and 1.4.12).
 * The labels are set through Directus and restored afterwards. The status
 * bar shows its cookie settings button with fake tracking IDs, the requests to
 * Cookiebot and Google Tag Manager answered by stubs (`support/tracking.ts`).
 */

import { GATE_CONNECT_MAX_LENGTH, SMALLEST_VIEWPORT } from '@jonathan-about/shared/terminal';
import type { Page } from '@playwright/test';
import {
	adminAuthorization,
	readListOrder,
	readSiteSettings,
	requestSiteSettingsUpdate,
	updateListItemField,
	updateSiteSettings,
} from './support/directus.ts';
import { expect, test } from './support/fixtures.ts';
import { waitForApplicationGate } from './support/intro.ts';
import { SEED } from './support/seed.ts';
import { nextFrames, TEXT_SPACING_CSS, waitForTerminal } from './support/terminal.ts';
import {
	FAKE_TRACKING,
	renderedCookiebotId,
	stubTracking,
	TRACKING_FIELDS,
	waitForTracking,
} from './support/tracking.ts';

/** Time a content change may take to reach the website. */
const PROPAGATION_TIMEOUT_MS = 10_000;

/** A label of 30 characters, the most the validation of `ui_gate_connect` accepts. */
const LONGEST_CONNECT = 'Click here to connect to my CV';

/** A label of `length` characters: words of four letters with a space between them. */
function labelOf(length: number): string {
	return Array.from({ length }, (_, index) => (index % 5 === 4 ? ' ' : 'abcd'[index % 5])).join('');
}

/** The longest values of the one-line labels of the gate controls and the status bar. */
const LONGEST_SETTINGS = {
	ui_skip_intro: labelOf(32),
	ui_sound: labelOf(16),
	ui_sound_on: labelOf(8),
	ui_sound_off: labelOf(8),
	ui_previous: labelOf(16),
	ui_next: labelOf(16),
	ui_replay: labelOf(16),
	ui_legal: labelOf(16),
	ui_cookie_settings: labelOf(24),
	ui_help: labelOf(16),
} as const;

/** The longest command label `pages.command_label` accepts (`string(20)`, `^[a-z0-9-]+$`). */
const LONGEST_COMMAND = 'abcdefghij-klmnopqrs';

/** Where a button and its label are drawn, in CSS pixels of the viewport. */
interface ButtonLayout {
	readonly text: string;
	readonly left: number;
	readonly right: number;
	readonly top: number;
	readonly bottom: number;
	/** The box of the label's glyphs, brackets included. */
	readonly textLeft: number;
	readonly textRight: number;
	/** Lines the label takes. */
	readonly lines: number;
}

/** Layout of the visible buttons inside `scope`. */
function buttonLayouts(page: Page, scope: string): Promise<ButtonLayout[]> {
	return page.evaluate((selector) => {
		const root = document.querySelector(selector);
		if (root === null) {
			throw new Error(`${selector} is missing`);
		}
		return Array.from(root.querySelectorAll<HTMLElement>('.button'))
			.filter((button) => button.getClientRects().length > 0)
			.map((button) => {
				const box = button.getBoundingClientRect();
				const range = document.createRange();
				range.selectNodeContents(button);
				const glyphs = range.getBoundingClientRect();
				const tops = new Set<number>();
				const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
				for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
					const text = document.createRange();
					text.selectNodeContents(node);
					for (const rect of Array.from(text.getClientRects())) {
						if (rect.width > 0) {
							tops.add(Math.round(rect.top));
						}
					}
				}
				return {
					text: button.textContent ?? '',
					left: box.left,
					right: box.right,
					top: box.top,
					bottom: box.bottom,
					textLeft: glyphs.left,
					textRight: glyphs.right,
					lines: tops.size,
				};
			});
	}, scope);
}

/** How far the page and each of `rows` scroll sideways, in CSS pixels. */
function sidewaysOverflow(page: Page, rows: readonly string[]): Promise<Record<string, number>> {
	return page.evaluate((selectors) => {
		const overflow = (element: Element): number => element.scrollWidth - element.clientWidth;
		return Object.fromEntries([
			['page', overflow(document.documentElement)],
			...selectors.flatMap((selector) =>
				Array.from(document.querySelectorAll(selector)).map((row) => [selector, overflow(row)]),
			),
		]);
	}, rows);
}

/** Expects every button to show its whole label inside the window, on one line unless `wraps`. */
function expectButtonsWithin(
	buttons: readonly ButtonLayout[],
	condition: string,
	wraps: boolean,
): void {
	for (const button of buttons) {
		const name = `${button.text} ${condition}`;
		expect(button.left, `left of ${name}`).toBeGreaterThanOrEqual(0);
		expect(button.right, `right of ${name}`).toBeLessThanOrEqual(SMALLEST_VIEWPORT.width);
		expect(button.textLeft, `label of ${name} from the button's left`).toBeGreaterThanOrEqual(
			button.left,
		);
		expect(button.textRight, `label of ${name} up to the button's right`).toBeLessThanOrEqual(
			button.right,
		);
		if (!wraps) {
			expect(button.lines, `lines of ${name}`).toBe(1);
		}
	}
}

/** Adds the text-spacing style sheet to the page when `spacing` and names the condition. */
async function applySpacing(page: Page, spacing: boolean): Promise<string> {
	if (!spacing) {
		return 'without text spacing';
	}
	await page.addStyleTag({ content: TEXT_SPACING_CSS });
	await nextFrames(page);
	return 'with text spacing';
}

/**
 * Reloads the page until, once it has started, the first element of each
 * selector has its text; an element the page does not show yet reads `null`.
 */
async function waitForTexts(
	page: Page,
	started: (page: Page) => Promise<void>,
	expected: Readonly<Record<string, string>>,
): Promise<void> {
	await expect
		.poll(
			async () => {
				await page.reload();
				await started(page);
				return Object.fromEntries(
					await Promise.all(
						Object.keys(expected).map(
							async (selector) =>
								[selector, (await page.locator(selector).allTextContents())[0] ?? null] as const,
						),
					),
				);
			},
			{ timeout: PROPAGATION_TIMEOUT_MS, intervals: [250] },
		)
		.toEqual(expected);
}

/** A button label in the brackets the website draws around it. */
function bracketed(label: string): string {
	return `[ ${label} ]`;
}

test.describe('gate connect label at 320x568', () => {
	test.use({ introSeen: false, viewport: SMALLEST_VIEWPORT });

	test('the longest label Directus accepts shows whole on one line beside the cursor, its focus outline in the window', async ({
		page,
		request,
	}) => {
		expect(LONGEST_CONNECT).toHaveLength(GATE_CONNECT_MAX_LENGTH);
		const authorization = await adminAuthorization(request);
		const original = await readSiteSettings(request, authorization, ['ui_gate_connect']);
		const longer = { ui_gate_connect: `${LONGEST_CONNECT}!` };
		await page.goto('/');
		await waitForApplicationGate(page);
		try {
			expect(await requestSiteSettingsUpdate(request, authorization, longer)).toBe(400);
			await updateSiteSettings(request, authorization, { ui_gate_connect: LONGEST_CONNECT });
			await waitForTexts(page, waitForApplicationGate, {
				'.gate-connect-button': bracketed(LONGEST_CONNECT),
			});
			const button = page.getByRole('button', { name: LONGEST_CONNECT });
			await expect(button).toBeFocused();
			let cursorWidth: number | undefined;
			for (const spacing of [false, true]) {
				const condition = await applySpacing(page, spacing);
				const [connect] = await buttonLayouts(page, '.gate-connect');
				if (connect === undefined) {
					throw new Error('the gate shows no connect button');
				}
				expectButtonsWithin([connect], condition, spacing);
				const row = await page.evaluate(() => {
					const element = document.querySelector('.gate-connect-button');
					const cursor = document.querySelector('.gate-cursor');
					if (element === null || cursor === null) {
						throw new Error('the gate shows no connect row');
					}
					const style = getComputedStyle(element);
					const box = cursor.getBoundingClientRect();
					return {
						focusVisible: element.matches(':focus-visible'),
						outlineStyle: style.outlineStyle,
						outline: Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset),
						cursorLeft: box.left,
						cursorRight: box.right,
						cursorWidth: box.width,
					};
				});
				expect(row.focusVisible, `focus indicator ${condition}`).toBe(true);
				expect(row.outlineStyle, `focus outline ${condition}`).not.toBe('none');
				expect(connect.left - row.outline, `outline left ${condition}`).toBeGreaterThanOrEqual(0);
				expect(connect.right + row.outline, `outline right ${condition}`).toBeLessThanOrEqual(
					SMALLEST_VIEWPORT.width,
				);
				expect(connect.top - row.outline, `outline top ${condition}`).toBeGreaterThanOrEqual(0);
				expect(connect.bottom + row.outline, `outline bottom ${condition}`).toBeLessThanOrEqual(
					SMALLEST_VIEWPORT.height,
				);
				expect(row.cursorLeft, `cursor left ${condition}`).toBeGreaterThanOrEqual(0);
				expect(row.cursorRight, `cursor before the button ${condition}`).toBeLessThanOrEqual(
					connect.left,
				);
				cursorWidth ??= row.cursorWidth;
				expect(row.cursorWidth, `cursor width ${condition}`).toBe(cursorWidth);
				expect(
					await sidewaysOverflow(page, ['.gate', '.gate-connect']),
					`sideways overflow ${condition}`,
				).toEqual({ page: 0, '.gate': 0, '.gate-connect': 0 });
			}
		} finally {
			await updateSiteSettings(request, authorization, original);
			await waitForTexts(page, waitForApplicationGate, {
				'.gate-connect-button': bracketed(SEED.labels.gateConnect),
			});
		}
	});
});

test.describe('one-line labels at their maxima at 320x568', () => {
	test.use({ viewport: SMALLEST_VIEWPORT });

	test('the status bar, the menu, the help button and the gate controls show whole labels', async ({
		page,
		request,
	}) => {
		const authorization = await adminAuthorization(request);
		const original = await readSiteSettings(request, authorization, [
			...Object.keys(LONGEST_SETTINGS),
			...TRACKING_FIELDS,
		]);
		const pages = await readListOrder(request, authorization, 'pages', 'command_label');
		const menuPage = pages.find((entry) => entry.label === SEED.pages[0]?.command);
		if (menuPage === undefined) {
			throw new Error('the first page of the seed is not in Directus');
		}
		await stubTracking(page);
		await page.goto('/');
		await waitForTerminal(page);
		try {
			await updateSiteSettings(request, authorization, { ...LONGEST_SETTINGS, ...FAKE_TRACKING });
			await updateListItemField(
				request,
				authorization,
				'pages',
				menuPage.id,
				'command_label',
				LONGEST_COMMAND,
			);
			await waitForTexts(page, waitForTerminal, {
				'.menu .button': bracketed(LONGEST_COMMAND),
				'.help-button': bracketed(LONGEST_SETTINGS.ui_help),
				'.status-bar [data-action="cookie-settings"]': bracketed(
					LONGEST_SETTINGS.ui_cookie_settings,
				),
			});
			for (const spacing of [false, true]) {
				const condition = await applySpacing(page, spacing);
				const buttons = await buttonLayouts(page, '.terminal');
				const texts = buttons.map((button) => button.text);
				for (const label of [
					LONGEST_COMMAND,
					`${LONGEST_SETTINGS.ui_sound}: ${LONGEST_SETTINGS.ui_sound_on}`,
					LONGEST_SETTINGS.ui_previous,
					LONGEST_SETTINGS.ui_next,
					LONGEST_SETTINGS.ui_replay,
					LONGEST_SETTINGS.ui_legal,
					LONGEST_SETTINGS.ui_cookie_settings,
					LONGEST_SETTINGS.ui_help,
				]) {
					expect(texts, `buttons of the terminal ${condition}`).toContain(bracketed(label));
				}
				expectButtonsWithin(buttons, condition, spacing);
				expect(
					await sidewaysOverflow(page, ['.menu', '.console', '.status-bar']),
					`sideways overflow ${condition}`,
				).toEqual({ page: 0, '.menu': 0, '.console': 0, '.status-bar': 0 });
			}

			await page.context().clearCookies();
			await page.reload();
			await waitForApplicationGate(page);
			await expect(page.locator('.gate-skip')).toHaveText(LONGEST_SETTINGS.ui_skip_intro);
			for (const spacing of [false, true]) {
				const condition = await applySpacing(page, spacing);
				const buttons = await buttonLayouts(page, '.gate-controls');
				expect(buttons, `gate controls ${condition}`).toHaveLength(2);
				expectButtonsWithin(buttons, condition, spacing);
				expect(
					await sidewaysOverflow(page, ['.gate', '.gate-controls']),
					`sideways overflow ${condition}`,
				).toEqual({ page: 0, '.gate': 0, '.gate-controls': 0 });
			}
		} finally {
			await updateSiteSettings(request, authorization, original);
			await updateListItemField(
				request,
				authorization,
				'pages',
				menuPage.id,
				'command_label',
				menuPage.label,
			);
			await waitForTracking(request, renderedCookiebotId(original));
			await page.context().clearCookies();
			await waitForTexts(page, waitForApplicationGate, {
				'.gate-skip': SEED.labels.skipIntro,
				'.menu .button': bracketed(menuPage.label),
				'.help-button': bracketed(SEED.labels.help),
			});
		}
	});
});
