/**
 * Back from another document to a page that the browser has kept in its
 * back/forward cache: the page as it was left, split again as after any
 * resize when the window has changed size meanwhile. Playwright launches
 * Chromium without the cache unless told otherwise, and its Firefox and
 * WebKit keep no page in it. Its default headless Chromium, the headless
 * shell, keeps no page in it either: unless CHROMIUM_EXECUTABLE_PATH names
 * a binary, these tests launch the full Chromium that Playwright installs
 * with it, in its new headless mode (the `chromium` channel). Under
 * Playwright's touch emulation, Chromium evicts the page from the cache at
 * times, and a page it restores leaves the emulation: these tests run in
 * the desktop Chromium project only.
 */

import { expect, test } from './support/fixtures.ts';
import { SEED } from './support/seed.ts';
import {
	focusOnDocumentOrDisplay,
	nextFrames,
	output,
	pagerPosition,
	waitForTerminal,
} from './support/terminal.ts';

declare global {
	interface Window {
		/** Whether the browser last showed the document from its back/forward cache (`pageshow`). */
		e2eRestoredFromCache?: boolean;
	}
}

test.use({
	launchOptions: [
		async ({ browserName, launchOptions }, use) => {
			const headlessShell =
				browserName === 'chromium' && launchOptions.executablePath === undefined;
			await use({
				...launchOptions,
				...(headlessShell ? { channel: 'chromium' } : {}),
				ignoreDefaultArgs: ['--disable-back-forward-cache'],
			});
		},
		{ scope: 'worker' },
	],
});

test.describe('Back from another document with the back/forward cache', () => {
	test.skip(
		({ browserName }) => browserName !== 'chromium',
		"Playwright's Firefox and WebKit keep no page in the back/forward cache",
	);
	test.skip(
		({ hasTouch }) => hasTouch,
		"under Playwright's touch emulation, Chromium evicts the page from the cache at times, and a page it restores matches `(pointer: fine)`",
	);

	const section = SEED.legalSections.at(-1);
	if (section === undefined) {
		throw new Error('the seed has no legal section');
	}
	for (const atFragment of [false, true]) {
		for (const resized of [false, true]) {
			test(`Back to /legal${atFragment ? ' at a fragment' : ''}, left split on a later screen, shows it as it was left${resized ? ', its place kept as the window, resized meanwhile, makes it scroll' : ''}`, async ({
				page,
			}) => {
				await page.addInitScript(() => {
					window.addEventListener('pageshow', (event) => {
						window.e2eRestoredFromCache = event.persisted;
					});
				});
				const terminal = page.locator('.terminal');
				await page.setViewportSize({ width: 1280, height: 800 });
				await page.goto(atFragment ? `/legal#${section.slug}` : '/legal');
				await waitForTerminal(page);
				await expect(terminal).toHaveAttribute('data-screens', 'fit');
				if (!atFragment) {
					await page.keyboard.press('PageDown');
					await expect(pagerPosition(page)).toHaveText(/^2\//);
					await page.keyboard.press('PageDown');
				}
				await expect(pagerPosition(page), 'a later screen').not.toHaveText(/^1\//);
				const screen = (await pagerPosition(page).textContent()) ?? '';
				const address = page.url();
				// The block that the screen shown was shown for: the section of the address, or the first
				// block of the screen moved to.
				const shownFor = output(page).locator(
					atFragment ? `section#${section.slug} h2` : '[data-block][data-screen-start]',
				);
				const index = await shownFor.evaluate((element) =>
					[...document.querySelectorAll('[data-output] [data-block]')].indexOf(element),
				);
				expect(index, 'a block of the output after the first').toBeGreaterThan(0);
				const block = output(page).locator('[data-block]').nth(index);

				await page.goto('/robots.txt');
				if (resized) {
					// A window where /legal scrolls, as a phone turned upright.
					await page.setViewportSize({ width: 640, height: 360 });
				}
				await page.goBack({ waitUntil: 'commit' });
				await expect
					.poll(() => page.evaluate(() => window.e2eRestoredFromCache === true), {
						message: 'the page comes from the back/forward cache',
					})
					.toBe(true);
				if (resized) {
					await expect(terminal).toHaveAttribute('data-screens', 'scroll');
					await expect(page).toHaveURL(
						atFragment ? new RegExp(`/legal#${section.slug}$`) : /\/legal$/,
					);
					const top = (): Promise<number> =>
						block.evaluate((element) => Math.round(element.getBoundingClientRect().top));
					await expect
						.poll(top, { message: 'the block of the screen shown, at the top of the window' })
						.toBe(0);
					await nextFrames(page);
					expect(await top(), 'the block stays there').toBe(0);
					expect(
						await page.evaluate(() => window.scrollY),
						'the page scrolled to it',
					).toBeGreaterThan(0);
				} else {
					await expect(page).toHaveURL(address);
					await expect(terminal).toHaveAttribute('data-screens', 'fit');
					await expect(pagerPosition(page), 'the screen left').toHaveText(screen);
					await expect(block, 'on the screen shown').not.toHaveAttribute('data-screen-hidden');
				}
				expect(
					await focusOnDocumentOrDisplay(page),
					'focus on the document, where the browser leaves it, or on the display',
				).toBe(true);
			});
		}
	}

	for (const [from, to] of [
		[
			{ width: 1280, height: 800 },
			{ width: 640, height: 360 },
		],
		[
			{ width: 640, height: 400 },
			{ width: 427, height: 267 },
		],
	] as const) {
		test(`Back to /legal ${from.width === 1280 ? 'left split on its last screen' : 'left scrolling'}, focus on a link of the menu on the display, keeps that link on the display as the window, resized meanwhile, makes it scroll`, async ({
			page,
		}) => {
			await page.addInitScript(() => {
				window.addEventListener('pageshow', (event) => {
					window.e2eRestoredFromCache = event.persisted;
				});
			});
			const terminal = page.locator('.terminal');
			await page.setViewportSize(from);
			await page.goto('/legal');
			await waitForTerminal(page);
			if (from.width === 1280) {
				await expect(terminal).toHaveAttribute('data-screens', 'fit');
				for (;;) {
					const [position, count] = ((await pagerPosition(page).textContent()) ?? '').split('/');
					if (position === count) {
						break;
					}
					await page.keyboard.press('PageDown');
					await expect(pagerPosition(page)).not.toHaveText(`${position}/${count}`);
				}
			} else {
				await expect(terminal).toHaveAttribute('data-screens', 'scroll');
			}
			const link = page.getByRole('navigation').getByRole('link').last();
			await link.focus();
			await expect(link, 'on the display as the page is left').toBeInViewport();

			await page.goto('/robots.txt');
			await page.setViewportSize(to);
			await page.goBack({ waitUntil: 'commit' });
			await expect
				.poll(() => page.evaluate(() => window.e2eRestoredFromCache === true), {
					message: 'the page comes from the back/forward cache',
				})
				.toBe(true);
			await expect(terminal).toHaveAttribute('data-screens', 'scroll');
			await nextFrames(page);
			await expect(link).toBeFocused();
			await expect(link, 'the link, whole in the window').toBeInViewport({ ratio: 1 });
			const below = await link.evaluate(
				(element) => window.innerHeight - element.getBoundingClientRect().bottom,
			);
			expect(
				Math.abs(below),
				'the link moved just enough to be inside the window, from below it',
			).toBeLessThanOrEqual(1);
		});
	}
});
