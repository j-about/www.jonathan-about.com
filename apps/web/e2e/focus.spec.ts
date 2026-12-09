/**
 * The focus rule of the terminal (`app/lib/focus.ts`): whatever changes the
 * screen shown, focus stays on something the visitor can see, never on a
 * hidden screen and never on the document.
 */

import { expect, test } from './support/fixtures.ts';
import {
	expectFocusVisible,
	nextFrames,
	output,
	pagerPosition,
	runCommand,
	TEXT_SPACING_CSS,
	waitForTerminal,
} from './support/terminal.ts';

/** A window in which /contact takes several screens, with a mouse or a touch screen. */
const SPLIT_VIEWPORT = { width: 480, height: 640 };

/** Browser zoom of a 1280x800 window: the same window in fewer CSS pixels. */
const ZOOM_STEPS: readonly (readonly [number, { width: number; height: number }])[] = [
	[200, { width: 640, height: 400 }],
	[300, { width: 427, height: 267 }],
	[400, { width: 320, height: 200 }],
];

test.describe('focus after a screen change', () => {
	test('a button of the log that prints on a new screen', async ({ page }) => {
		await page.setViewportSize({ width: 320, height: 568 });
		await page.goto('/');
		await waitForTerminal(page);
		await runCommand(page, 'skils');
		const suggestion = page.getByRole('log').getByRole('button', { name: 'ls', exact: true });
		await suggestion.focus();
		await page.keyboard.press('Enter');
		await expect(page.getByRole('log').locator('.transcript-entry')).toHaveCount(2);
		const [position, count] = ((await pagerPosition(page).textContent()) ?? '').split('/');
		expect(position, 'the output of ls is on the last screen').toBe(count);
		await expect
			.poll(
				() => suggestion.evaluate((element) => element.closest('[data-screen-hidden]') !== null),
				{ message: 'the button used is on an earlier screen' },
			)
			.toBe(true);
		await expectFocusVisible(page, 'after the button ran ls');
		await page.keyboard.press('Enter');
		await expectFocusVisible(page, 'after Enter again');
		await page.keyboard.press('Tab');
		await expectFocusVisible(page, 'after Tab');
	});

	test('a resize or a zoom that splits the page keeps the focused link on screen', async ({
		page,
	}) => {
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto('/contact');
		await waitForTerminal(page);
		await expect(pagerPosition(page)).toHaveText('1/1');
		const link = page.locator('main > .output a').last();
		await link.focus();
		await page.setViewportSize(SPLIT_VIEWPORT);
		await expect(pagerPosition(page)).not.toHaveText('1/1');
		await expect(link).toBeFocused();
		await expectFocusVisible(page, 'after the resize');
	});

	test('text spacing added after load keeps the focused link on screen', async ({ page }) => {
		await page.setViewportSize(SPLIT_VIEWPORT);
		await page.goto('/contact');
		await waitForTerminal(page);
		const link = page.locator('main > .output a').last();
		await link.focus();
		await expectFocusVisible(page, 'before text spacing');
		await page.addStyleTag({ content: TEXT_SPACING_CSS });
		await nextFrames(page);
		await expect(link).toBeFocused();
		await expectFocusVisible(page, 'after text spacing');
	});

	test('the clear button of the log hands focus to the main area', async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto('/');
		await waitForTerminal(page);
		await runCommand(page, 'cler');
		const clear = page.getByRole('log').getByRole('button', { name: 'clear', exact: true });
		await clear.focus();
		await page.keyboard.press('Enter');
		await expect(output(page).locator('[data-block]')).toHaveCount(0);
		await expect(page.getByRole('main')).toBeFocused();
		await expectFocusVisible(page, 'after clear');
		await page.keyboard.press('Tab');
		await expectFocusVisible(page, 'after Tab');
	});

	for (const path of ['/legal', '/contact']) {
		test(`zooming up to 400 % keeps the focused link of ${path} on the display`, async ({
			page,
		}) => {
			await page.setViewportSize({ width: 1280, height: 800 });
			await page.goto(path);
			await waitForTerminal(page);
			const links = output(page).locator('a');
			const link = links.nth(Math.floor((await links.count()) / 2));
			await link.focus();
			for (const [zoom, size] of ZOOM_STEPS) {
				await page.setViewportSize(size);
				await nextFrames(page);
				await expect(link).toBeFocused();
				await expectFocusVisible(page, `at ${zoom} %`);
			}
		});
	}

	test('a split of a page scrolled away from the focused link keeps its place', async ({
		page,
	}) => {
		await page.setViewportSize({ width: 640, height: 360 });
		await page.goto('/legal');
		await waitForTerminal(page);
		await expect(page.locator('.terminal')).toHaveAttribute('data-screens', 'scroll');
		const link = output(page).locator('a').first();
		await link.focus();
		const heading = output(page).locator('h2').last();
		await heading.evaluate((element) => {
			element.scrollIntoView();
		});
		await nextFrames(page);
		await expect(link).not.toBeInViewport();
		const top = (): Promise<number> =>
			heading.evaluate((element) => element.getBoundingClientRect().top);
		const before = await top();
		await page.setViewportSize({ width: 640, height: 340 });
		await nextFrames(page);
		await expect(link).toBeFocused();
		await expect(link, 'the page does not scroll back to the focused link').not.toBeInViewport();
		expect(Math.abs((await top()) - before), 'the heading stays where it was').toBeLessThanOrEqual(
			1,
		);
	});

	test('Page Down from a link of the output moves focus to the screen shown', async ({ page }) => {
		await page.setViewportSize(SPLIT_VIEWPORT);
		await page.goto('/contact');
		await waitForTerminal(page);
		await expect(pagerPosition(page)).toHaveText(/^1\/[2-9]/);
		await page.locator('main > .output a').first().focus();
		await page.keyboard.press('PageDown');
		await expect(pagerPosition(page)).toHaveText(/^2\//);
		await expectFocusVisible(page, 'after Page Down');
	});
});
