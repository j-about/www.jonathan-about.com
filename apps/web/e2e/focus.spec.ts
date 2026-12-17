/**
 * The focus rule of the terminal (`app/lib/focus.ts`): whatever changes the
 * screen shown, focus stays on something the visitor can see, never on a
 * hidden screen and never on the document.
 */

import type { JSHandle, Locator, Page } from '@playwright/test';
import { expect, test } from './support/fixtures.ts';
import { SEED } from './support/seed.ts';
import { holdClientEntry, holdLoad } from './support/start.ts';
import {
	announcer,
	commandInput,
	expectFocusOnDisplay,
	expectFocusVisible,
	expectTabGoesOn,
	focusOnDocumentOrDisplay,
	nextFrames,
	output,
	pagePrompt,
	pagerPosition,
	readLayoutWhenParsed,
	runCommand,
	TEXT_SPACING_CSS,
	waitForTerminal,
} from './support/terminal.ts';

declare global {
	interface Window {
		/** The element that the first key pressed in the page moved focus to. */
		focusedByFirstKey?: EventTarget | null;
		/** Set in a document to tell whether a navigation keeps it. */
		e2eSameDocument?: boolean;
		/** The focused element when the browser last reported Back or Forward (`popstate`). */
		e2eFocusAtPop?: Element | null;
		/** How many changes of fragment the browser has reported (`hashchange`). */
		e2eHashChanges?: number;
		/** Whether a resize had taken the focused element off the display as it was reported. */
		e2eOffDisplayAtResize?: boolean;
	}
}

/**
 * Records in `window.focusedByFirstKey` the element that the first key
 * pressed in the page moves focus to, as it takes focus: in the task of the
 * key press.
 */
async function recordFocusOfFirstKey(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const record = (event: FocusEvent): void => {
			window.focusedByFirstKey = event.target;
		};
		document.addEventListener(
			'keydown',
			() => {
				document.addEventListener('focusin', record, { capture: true, once: true });
				window.setTimeout(() => {
					document.removeEventListener('focusin', record, { capture: true });
				});
			},
			{ capture: true, once: true },
		);
	});
}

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

	/** Controls outside the output, which a split keeps on the display as it does a link of it. */
	const OUTSIDE_OUTPUT: readonly (readonly [string, (page: Page) => Locator])[] = [
		['a link of the menu', (page) => page.getByRole('navigation').getByRole('link').last()],
		['the help button', (page) => page.locator('.help-button')],
		['the command field', commandInput],
	];

	for (const [name, control] of OUTSIDE_OUTPUT) {
		for (const path of ['/legal', '/']) {
			test(`zooming up to 400 % keeps ${name} on the display, from the last screen of ${path}`, async ({
				page,
			}) => {
				await page.setViewportSize({ width: 1280, height: 800 });
				await page.goto(path);
				await waitForTerminal(page);
				for (;;) {
					const [position, count] = ((await pagerPosition(page).textContent()) ?? '').split('/');
					if (position === count) {
						break;
					}
					await page.keyboard.press('PageDown');
					await expect(pagerPosition(page)).not.toHaveText(`${position}/${count}`);
				}
				const focused = control(page);
				await focused.focus();
				await expectFocusVisible(page, 'at 100 %');
				for (const [zoom, size] of ZOOM_STEPS) {
					await page.setViewportSize(size);
					await nextFrames(page);
					await expect(focused).toBeFocused();
					await expectFocusVisible(page, `at ${zoom} %`);
				}
				await expect(page.locator('.terminal'), 'the page scrolls at 400 %').toHaveAttribute(
					'data-screens',
					'scroll',
				);
			});
		}
	}

	for (const [size, path, command] of [
		[{ width: 640, height: 400 }, '/legal', 'ls'],
		[{ width: 320, height: 200 }, '/', 'help'],
	] as const) {
		test(`the output of \`${command}\` on ${path} at ${size.width}x${size.height}, where the page scrolls, keeps the command field on the display`, async ({
			page,
		}) => {
			await page.setViewportSize(size);
			await page.goto(path);
			await waitForTerminal(page);
			await expect(page.locator('.terminal')).toHaveAttribute('data-screens', 'scroll');
			const field = commandInput(page);
			await field.click();
			await expectFocusVisible(page, 'before the command');
			await runCommand(page, command);
			await expect(page.getByRole('log')).toContainText(command);
			await nextFrames(page);
			await expect(field).toBeFocused();
			await expectFocusVisible(page, 'after the output');
		});
	}

	test('a split keeps the focused link of the menu on the display when focus comes back to it before the split', async ({
		page,
	}) => {
		await page.setViewportSize({ width: 640, height: 400 });
		await page.goto('/legal');
		await waitForTerminal(page);
		await expect(page.locator('.terminal')).toHaveAttribute('data-screens', 'scroll');
		const link = page.getByRole('navigation').getByRole('link').last();
		await link.focus();
		await link.evaluate((element) => {
			element.scrollIntoView({ block: 'end' });
		});
		await expectFocusVisible(page, 'before the resize');
		// With the link at the bottom of the window, the resize takes it below the window and calls
		// for a split at the next frame. As the resize is reported, focus comes back to the link
		// (focus and focusin), as browsers give it back to the focused element when the window is
		// focused again.
		await link.evaluate((element) => {
			window.addEventListener(
				'resize',
				() => {
					window.e2eOffDisplayAtResize = element.getBoundingClientRect().top >= window.innerHeight;
					if (element instanceof HTMLElement) {
						element.blur();
						element.focus({ preventScroll: true });
					}
				},
				{ once: true },
			);
		});
		await page.setViewportSize({ width: 427, height: 267 });
		await nextFrames(page);
		expect(
			await page.evaluate(() => window.e2eOffDisplayAtResize),
			'the resize takes the link off the display',
		).toBe(true);
		await expect(link).toBeFocused();
		await expectFocusVisible(page, 'after the split');
	});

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

test.describe('focus after a link to a fragment of the page', () => {
	const section = SEED.legalSections.at(-1);
	if (section === undefined) {
		throw new Error('the seed has no legal section');
	}
	const sectionAddress = `/legal#${section.slug}`;
	const scrollingWindow = {
		name: '640x360, where /legal scrolls',
		viewport: { width: 640, height: 360 },
		mode: 'scroll',
	};
	const windows = [
		{ name: '1280x800', viewport: { width: 1280, height: 800 }, mode: 'fit' },
		{ name: '320x568', viewport: { width: 320, height: 568 }, mode: 'fit' },
		scrollingWindow,
	];
	for (const { name, viewport, mode } of windows) {
		for (const activation of ['Enter', 'a click']) {
			test(`${activation} on a link of the contents of /legal at ${name} focuses its section`, async ({
				page,
			}) => {
				await page.setViewportSize(viewport);
				await page.goto('/legal');
				await waitForTerminal(page);
				await expect(page.locator('.terminal')).toHaveAttribute('data-screens', mode);
				const link = output(page).locator(`.toc a[href="#${section.slug}"]`);
				if (activation === 'Enter') {
					await link.focus();
					await page.keyboard.press('Enter');
				} else {
					await link.click();
				}
				await expect(page).toHaveURL(new RegExp(`#${section.slug}$`));
				const target = output(page).locator(`section#${section.slug}`);
				await expect(target).toBeFocused();
				await expect(target.locator('h2')).toBeInViewport();
				if (mode === 'fit') {
					await expect(pagerPosition(page)).not.toHaveText(/^1\//);
				}
				const focus = await page.evaluate(() => ({
					onDocument: document.activeElement === document.body,
					hidden: document.activeElement?.closest('[data-screen-hidden]') !== null,
				}));
				expect(focus, 'focus is on the section, shown').toEqual({
					onDocument: false,
					hidden: false,
				});
				await expect(announcer(page), 'focus, not the live region, tells the screen').toHaveText(
					'',
				);

				await page.keyboard.press('Tab');
				const afterTarget = await target.evaluate((element) => {
					const active = document.activeElement;
					return (
						active !== null &&
						(element.compareDocumentPosition(active) &
							(Node.DOCUMENT_POSITION_FOLLOWING | Node.DOCUMENT_POSITION_CONTAINED_BY)) !==
							0
					);
				});
				expect(afterTarget, 'Tab goes on from the section').toBe(true);
				await expectFocusVisible(page, 'after Tab');
			});
		}
	}

	const first = SEED.legalSections.at(0);
	const before = SEED.legalSections.at(-2);
	if (first === undefined || before === undefined) {
		throw new Error('the seed has fewer than two legal sections');
	}

	/**
	 * Opens the address shown with the fragment `slug`, as typing it in the
	 * address bar does: the browser creates a new entry in the same document.
	 */
	async function typeFragment(page: Page, slug: string): Promise<void> {
		const address = new URL(page.url());
		address.hash = slug;
		await page.evaluate(() => {
			window.e2eSameDocument = true;
		});
		await page.goto(address.href);
		expect(
			await page.evaluate(() => window.e2eSameDocument),
			`#${slug} typed: the same document`,
		).toBe(true);
	}

	/** What the browser has done with the address shown, typed again in the address bar. */
	interface AddressTypedAgain {
		/** Whether the browser has kept the document. */
		readonly sameDocument: boolean;
		/** How many entries the browser has added to the session history. */
		readonly entriesAdded: number;
	}

	/**
	 * What each browser does with the address shown, typed again with its fragment: Chromium
	 * creates another entry in the document, Firefox replaces the entry shown in the document,
	 * and WebKit loads the document again into the entry.
	 */
	const ADDRESS_TYPED_AGAIN: Readonly<Record<string, AddressTypedAgain>> = {
		chromium: { sameDocument: true, entriesAdded: 1 },
		firefox: { sameDocument: true, entriesAdded: 0 },
		webkit: { sameDocument: false, entriesAdded: 0 },
	};

	/** Opens the address shown again, as typing it in the address bar does. */
	async function typeAddressAgain(page: Page): Promise<AddressTypedAgain> {
		const entries = await page.evaluate(() => {
			window.e2eSameDocument = true;
			return window.history.length;
		});
		await page.goto(page.url());
		return page.evaluate(
			(before) => ({
				sameDocument: window.e2eSameDocument === true,
				entriesAdded: window.history.length - before,
			}),
			entries,
		);
	}

	/** How a test creates the history entry of a fragment of `/legal`, its target then focused. */
	const fragmentEntries = [
		{
			name: 'a link of the contents',
			open: async (page: Page, slug: string): Promise<void> => {
				await output(page).locator(`.toc a[href="#${slug}"]`).focus();
				await page.keyboard.press('Enter');
			},
		},
		{ name: 'a fragment typed in the address bar', open: typeFragment },
	];
	for (const { name, viewport, mode } of windows) {
		test(`links of the contents of /legal at ${name}, one after another and the same one twice, focus their section`, async ({
			page,
		}) => {
			await page.setViewportSize(viewport);
			await page.goto('/legal');
			await waitForTerminal(page);
			await expect(page.locator('.terminal')).toHaveAttribute('data-screens', mode);
			const entries = (): Promise<number> => page.evaluate(() => window.history.length);
			const follow = async (slug: string, activation: 'Enter' | 'a click'): Promise<void> => {
				const link = output(page).locator(`.toc a[href="#${slug}"]`);
				await link.focus();
				if (activation === 'Enter') {
					await page.keyboard.press('Enter');
				} else {
					await link.click();
				}
				await expect(page).toHaveURL(new RegExp(`#${slug}$`));
				const target = output(page).locator(`section#${slug}`);
				await expect(target, `${activation} on the link to #${slug}`).toBeFocused();
				await expect(target.locator('h2'), 'the section starts on the display').toBeInViewport();
			};
			await follow(section.slug, 'Enter');
			const afterFirst = await entries();
			await follow(section.slug, 'a click');
			await follow(section.slug, 'Enter');
			expect(await entries(), 'the link the address names replaces its entry').toBe(afterFirst);
			await follow(first.slug, 'Enter');
			expect(await entries(), 'a link to another fragment adds an entry').toBe(afterFirst + 1);
		});
	}

	for (const { name, open } of fragmentEntries) {
		test(`Back and Forward to the entry of ${name} keep focus on the display when /legal scrolls`, async ({
			page,
		}) => {
			await page.setViewportSize({ width: 640, height: 360 });
			await page.goto('/legal');
			await waitForTerminal(page);
			await expect(page.locator('.terminal')).toHaveAttribute('data-screens', 'scroll');
			const scrollY = (): Promise<number> => page.evaluate(() => Math.round(window.scrollY));
			await open(page, before.slug);
			await expect(output(page).locator(`section#${before.slug}`)).toBeFocused();
			expect(
				await page.evaluate(() => window.history.scrollRestoration),
				'the browser restores no place of its own on the new entry',
			).toBe('manual');
			const later = output(page).locator(`section#${section.slug} a`).first();
			await later.focus();
			await expect(later).toBeInViewport();
			const place = await scrollY();
			expect(place, 'the link is further down').toBeGreaterThan(0);

			await page.goBack();
			await expect(page).not.toHaveURL(/#/);
			await expect.poll(scrollY, { message: 'Back returns to the top of the page' }).toBe(0);
			await expectFocusOnDisplay(page, 'after Back');

			await page.goForward();
			await expect(page).toHaveURL(new RegExp(`#${before.slug}$`));
			await expect.poll(scrollY, { message: 'Forward returns to the place left' }).toBe(place);
			await expectFocusOnDisplay(page, 'after Forward');
			await page.keyboard.press('Tab');
			await expectFocusOnDisplay(page, 'after Tab');

			// Another page, read from its main area, then Back to the entry.
			await runCommand(page, 'cd skills');
			await expect(pagePrompt(page)).toHaveText(/ cd skills$/);
			await page.locator('main').focus();
			await page.goBack();
			await expect(page).toHaveURL(new RegExp(`#${before.slug}$`));
			await expect(pagePrompt(page)).toHaveText(/ legal$/);
			await expectFocusOnDisplay(page, 'after Back from another page');
		});
	}

	test('Back and Forward between the entries of a link of the contents and of a fragment typed after it return each to its place, focus on the display, when /legal scrolls', async ({
		page,
	}) => {
		await page.addInitScript(() => {
			window.e2eHashChanges = 0;
			window.addEventListener('hashchange', () => {
				window.e2eHashChanges = (window.e2eHashChanges ?? 0) + 1;
			});
		});
		await page.setViewportSize({ width: 640, height: 360 });
		await page.goto('/legal');
		await waitForTerminal(page);
		await expect(page.locator('.terminal')).toHaveAttribute('data-screens', 'scroll');
		const scrollY = (): Promise<number> => page.evaluate(() => Math.round(window.scrollY));
		const hashChanges = (): Promise<number> => page.evaluate(() => window.e2eHashChanges ?? 0);
		/**
		 * Goes Back or Forward, then waits until the browser has reported the
		 * change of fragment and drawn a few frames: any scroll of its own is done.
		 */
		const traverse = async (step: () => Promise<unknown>): Promise<void> => {
			const changes = await hashChanges();
			await step();
			await expect.poll(hashChanges).toBe(changes + 1);
			await nextFrames(page);
		};

		await output(page).locator(`.toc a[href="#${first.slug}"]`).focus();
		await page.keyboard.press('Enter');
		await expect(output(page).locator(`section#${first.slug}`)).toBeFocused();
		const linkPlace = await scrollY();
		await typeFragment(page, before.slug);
		await expect(output(page).locator(`section#${before.slug}`)).toBeFocused();
		const later = output(page).locator(`section#${section.slug} a`).first();
		await later.focus();
		await expect(later).toBeInViewport();
		const place = await scrollY();
		expect(place, 'the link is further down than the section of the first link').toBeGreaterThan(
			linkPlace,
		);

		await traverse(() => page.goBack());
		await expect(page).toHaveURL(new RegExp(`#${first.slug}$`));
		expect(await scrollY(), 'Back returns to the place of the entry of the link').toBe(linkPlace);
		await expectFocusOnDisplay(page, 'after Back');

		await traverse(() => page.goForward());
		await expect(page).toHaveURL(new RegExp(`#${before.slug}$`));
		expect(
			await page.evaluate(() => window.history.scrollRestoration),
			'the browser restores no place of its own on the typed entry',
		).toBe('manual');
		expect(await scrollY(), 'Forward returns to the place left').toBe(place);
		await expectFocusOnDisplay(page, 'after Forward');
		await expectTabGoesOn(page, 'after Forward');
	});

	for (const { name, open } of fragmentEntries) {
		test(`Back and Forward to the entry of ${name} move focus off the display outside the output, as on a link of the menu, when /legal scrolls`, async ({
			page,
		}) => {
			await page.setViewportSize(scrollingWindow.viewport);
			await page.goto('/legal');
			await waitForTerminal(page);
			await expect(page.locator('.terminal')).toHaveAttribute('data-screens', 'scroll');
			const target = (slug: string): Locator => output(page).locator(`section#${slug}`);
			await open(page, first.slug);
			await expect(target(first.slug)).toBeFocused();
			await open(page, section.slug);
			await expect(target(section.slug)).toBeFocused();
			// The menu, after the output at the bottom of the page.
			const menuLink = page.locator('nav.menu a').first();
			await menuLink.focus();
			await expect(menuLink).toBeInViewport();

			await page.goBack();
			await expect(page).toHaveURL(new RegExp(`#${first.slug}$`));
			await expect(
				menuLink,
				'after Back, the link of the menu is off the display',
			).not.toBeInViewport();
			await expectFocusOnDisplay(page, 'after Back');
			await expect(target(first.slug), 'after Back, the section of the entry').toBeFocused();

			await page.goForward();
			await expect(page).toHaveURL(new RegExp(`#${section.slug}$`));
			await expectFocusOnDisplay(page, 'after Forward');
			await expectTabGoesOn(page, 'after Forward');
		});
	}

	test('Back to the entry of a fragment typed again in the address bar returns to its place, when /legal scrolls', async ({
		page,
	}) => {
		await page.setViewportSize(scrollingWindow.viewport);
		await page.goto('/legal');
		await waitForTerminal(page);
		await expect(page.locator('.terminal')).toHaveAttribute('data-screens', 'scroll');
		const scrollY = (): Promise<number> => page.evaluate(() => Math.round(window.scrollY));
		const target = output(page).locator(`section#${first.slug}`);
		await typeFragment(page, first.slug);
		await expect(target).toBeFocused();
		// The address shown, typed again: Chromium creates another entry in the document, Firefox
		// replaces the entry without telling the page with `popstate`, and WebKit loads the document
		// again into the entry.
		await page.goto(page.url());
		await waitForTerminal(page);
		await expect(target.locator('h2'), 'typed again, the section shown').toBeInViewport();
		const later = output(page).locator(`section#${section.slug} a`).first();
		await later.focus();
		await expect(later).toBeInViewport();
		const place = await scrollY();
		expect(place, 'the link is further down than the section').toBeGreaterThan(0);
		await typeFragment(page, before.slug);
		await expect(output(page).locator(`section#${before.slug}`)).toBeFocused();

		await page.goBack();
		await expect(page).toHaveURL(new RegExp(`#${first.slug}$`));
		await expect.poll(scrollY, { message: 'Back returns to the place left' }).toBe(place);
		await nextFrames(page);
		expect(await scrollY(), 'the page stays at the place left').toBe(place);
		await expectFocusOnDisplay(page, 'after Back');
	});

	for (const { name, viewport, mode } of windows) {
		test(`the address shown, typed again with its fragment, shows its section and focuses it at ${name}`, async ({
			page,
			browserName,
		}) => {
			await page.setViewportSize(viewport);
			// When /legal scrolls, the first section, with a link further down to move to.
			const slug = mode === 'fit' ? section.slug : first.slug;
			const target = output(page).locator(`section#${slug}`);
			await page.goto(`/legal#${slug}`);
			await waitForTerminal(page);
			await expect(page.locator('.terminal')).toHaveAttribute('data-screens', mode);
			const heading = target.locator('h2');
			await expect(heading, 'the section, shown').toBeInViewport();
			const screen = (await pagerPosition(page).textContent()) ?? '';
			if (mode === 'fit') {
				expect(screen, 'the section is on a later screen').not.toMatch(/^1\//);
				await page.keyboard.press('PageUp');
				await expect(pagerPosition(page), 'Page Up shows the screen before').not.toHaveText(screen);
				await expect(heading, 'the section, left on its screen').toHaveAttribute(
					'data-screen-hidden',
				);
			} else {
				const later = output(page).locator(`section#${section.slug} a`).first();
				await later.focus();
				await expect(later).toBeInViewport();
				await expect(heading, 'the section, left above').not.toBeInViewport();
			}

			const typed = await typeAddressAgain(page);
			expect(typed, 'what the browser does').toEqual(ADDRESS_TYPED_AGAIN[browserName]);
			await waitForTerminal(page);
			await expect(page).toHaveURL(new RegExp(`/legal(\\?page=\\d+)?#${slug}$`));
			await expect(heading, 'the section, shown').not.toHaveAttribute('data-screen-hidden');
			await expect(heading, 'the section, shown').toBeInViewport();
			if (mode === 'fit') {
				await expect(pagerPosition(page), 'the screen of the section').toHaveText(screen);
			} else {
				const sectionTop = (): Promise<number> =>
					target.evaluate((element) => Math.round(element.getBoundingClientRect().top));
				await expect.poll(sectionTop, { message: 'the section at the top of the window' }).toBe(0);
				await nextFrames(page);
				expect(await sectionTop(), 'the section stays there').toBe(0);
			}
			if (typed.sameDocument) {
				await expect(target, 'the section, focused').toBeFocused();
				expect(
					await page.evaluate(() => window.history.scrollRestoration),
					'the browser restores no place of its own on the entry',
				).toBe('manual');
				await expectTabGoesOn(page, 'typed again');
			} else {
				expect(
					await focusOnDocumentOrDisplay(page),
					'focus on the document, where the browser leaves it, or on the display',
				).toBe(true);
			}
		});
	}

	for (const { name, viewport, mode } of windows) {
		test(`a fragment typed in the address bar, then again, that names nothing in the output keeps focus on the display at ${name}`, async ({
			page,
			browserName,
		}) => {
			await page.setViewportSize(viewport);
			await page.goto('/legal');
			await waitForTerminal(page);
			await expect(page.locator('.terminal')).toHaveAttribute('data-screens', mode);
			const link = output(page).locator(`section#${section.slug} a`).first();
			await link.focus();
			await expect(link).toBeInViewport();
			const screen = (await pagerPosition(page).textContent()) ?? '';
			await typeFragment(page, 'nothing-here');
			await expect(page).toHaveURL(/#nothing-here$/);
			await nextFrames(page);
			if (mode === 'fit') {
				await expect(pagerPosition(page), 'the screen of the address').toHaveText(screen);
			}
			await expectFocusOnDisplay(page, '#nothing-here typed');
			await expectTabGoesOn(page, '#nothing-here typed');

			const typed = await typeAddressAgain(page);
			expect(typed, 'typed again, what the browser does').toEqual(ADDRESS_TYPED_AGAIN[browserName]);
			await waitForTerminal(page);
			await expect(page).toHaveURL(/#nothing-here$/);
			await nextFrames(page);
			if (mode === 'fit') {
				await expect(pagerPosition(page), 'typed again, the screen of the address').toHaveText(
					screen,
				);
			}
			if (typed.sameDocument) {
				await expectFocusOnDisplay(page, '#nothing-here typed again');
				await expectTabGoesOn(page, '#nothing-here typed again');
			} else {
				expect(
					await focusOnDocumentOrDisplay(page),
					'typed again, focus on the document, where the browser leaves it, or on the display',
				).toBe(true);
			}
		});
	}

	for (const { name, viewport, mode } of windows) {
		test(`the skip link, pressed once and again, focuses the main area on the display at ${name}, and Back keeps focus on the display`, async ({
			page,
		}) => {
			await page.setViewportSize(viewport);
			// A later screen when the page is split, which the skip link keeps.
			await page.goto(mode === 'fit' ? '/legal?page=2' : '/legal');
			await waitForTerminal(page);
			await expect(page.locator('.terminal')).toHaveAttribute('data-screens', mode);
			const screen = (await pagerPosition(page).textContent()) ?? '';
			if (mode === 'fit') {
				expect(screen, 'the second screen').toMatch(/^2\//);
			} else {
				const later = output(page).locator(`section#${section.slug} a`).first();
				await later.focus();
				await expect(later).toBeInViewport();
			}
			const skipLink = page.locator('.skip-link');
			await skipLink.focus();
			await expect(skipLink).toBeInViewport();
			await page.keyboard.press('Enter');
			await expect(page).toHaveURL(/#content$/);
			await nextFrames(page);
			await expect(page.locator('main'), 'the main area, which the browser focuses').toBeFocused();
			await expectFocusOnDisplay(page, 'after the skip link');
			await expect(pagerPosition(page), 'the screen of the address').toHaveText(screen);
			await expectTabGoesOn(page, 'after the skip link');

			// Pressed again, it links to the address shown, which names the screen that Tab has shown:
			// the browser replaces the entry.
			const entries = await page.evaluate(() => window.history.length);
			const shown = (await pagerPosition(page).textContent()) ?? '';
			await skipLink.focus();
			await expect(skipLink).toBeInViewport();
			await page.keyboard.press('Enter');
			await expect(page).toHaveURL(/#content$/);
			await nextFrames(page);
			await expect(page.locator('main'), 'pressed again, the main area').toBeFocused();
			await expectFocusOnDisplay(page, 'after the skip link pressed again');
			await expect(pagerPosition(page), 'pressed again, the screen of the address').toHaveText(
				shown,
			);
			expect(await page.evaluate(() => window.history.length), 'no entry added').toBe(entries);

			await page.goBack();
			await expect(page).not.toHaveURL(/#content$/);
			await expect(pagerPosition(page), 'after Back, the screen of the address').toHaveText(screen);
			await expectFocusOnDisplay(page, 'after Back');
		});
	}

	for (const typed of [false, true]) {
		test(`a reload of /legal${typed ? ' at a fragment typed in the address bar' : ''} returns to its place once laid out, and so does Back from another document, when it scrolls`, async ({
			page,
		}) => {
			await page.setViewportSize(scrollingWindow.viewport);
			await page.goto('/legal');
			await waitForTerminal(page);
			await expect(page.locator('.terminal')).toHaveAttribute('data-screens', 'scroll');
			if (typed) {
				await typeFragment(page, first.slug);
				await expect(output(page).locator(`section#${first.slug}`)).toBeFocused();
			}
			const address = page.url();
			const scrollY = (): Promise<number> => page.evaluate(() => Math.round(window.scrollY));
			/**
			 * Scrolls the page to `place`, away from the top and from the section of the address, and
			 * lets the browser report the scroll, as it does before the visitor goes on.
			 */
			const scrollTo = async (place: number): Promise<void> => {
				await page.evaluate((top) => window.scrollTo(0, top), place);
				await expect.poll(scrollY).toBe(place);
				await nextFrames(page);
			};
			/** Expects the page at `place` once laid out, focus on the document or on the display. */
			const expectAt = async (place: number, label: string): Promise<void> => {
				await expect(page).toHaveURL(address);
				await waitForTerminal(page);
				await expect.poll(scrollY, { message: `${label}: the place left` }).toBe(place);
				await nextFrames(page);
				expect(await scrollY(), `${label}: the page stays there`).toBe(place);
				expect(
					await focusOnDocumentOrDisplay(page),
					`${label}: focus on the document, where the browser leaves it, or on the display`,
				).toBe(true);
			};

			await scrollTo(900);
			await page.reload();
			await expectAt(900, 'after the reload');

			await scrollTo(700);
			await page.goto('/robots.txt');
			await page.goBack();
			await expectAt(700, 'after Back from another document');
		});
	}

	test('Back from another document to the entry of a fragment left while /legal was split starts at its section, once /legal scrolls', async ({
		page,
	}) => {
		const terminal = page.locator('.terminal');
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto(`/legal#${section.slug}`);
		await waitForTerminal(page);
		await expect(terminal).toHaveAttribute('data-screens', 'fit');
		await expect(output(page).locator(`section#${section.slug}`)).toBeInViewport();
		await expect(pagerPosition(page), 'split, the screen of the section').not.toHaveText(/^1\//);
		await page.goto('/robots.txt');
		// A window where /legal scrolls, as a phone turned upright again.
		await page.setViewportSize(scrollingWindow.viewport);
		await page.goBack();
		await expect(page).toHaveURL(new RegExp(`/legal(\\?page=\\d+)?#${section.slug}$`));
		await waitForTerminal(page);
		await expect(terminal).toHaveAttribute('data-screens', 'scroll');
		const sectionTop = (): Promise<number> =>
			page.evaluate(
				(slug) =>
					Math.round(document.getElementById(slug)?.getBoundingClientRect().top ?? Number.NaN),
				section.slug,
			);
		await expect.poll(sectionTop, { message: 'the section at the top of the window' }).toBe(0);
		await nextFrames(page);
		expect(await sectionTop(), 'the section stays there').toBe(0);
		expect(await page.evaluate(() => window.scrollY), 'the page scrolled to it').toBeGreaterThan(0);
		expect(
			await focusOnDocumentOrDisplay(page),
			'focus on the document, where the browser leaves it, or on the display',
		).toBe(true);
	});

	/** Follows the link of the menu to /skills and waits until that page is shown. */
	async function followMenuToSkills(page: Page): Promise<void> {
		await page.getByRole('navigation').getByRole('link', { name: 'skills', exact: true }).click();
		await expect(page).toHaveURL(/\/skills(\?page=\d+)?$/);
		await expect(pagePrompt(page)).toContainText('skills');
	}

	/**
	 * Goes Back to the entry of /legal, at the fragment `slug` or at none, in a window where /legal
	 * scrolls, and expects it at the section of the fragment, or at the top, and staying there.
	 */
	const expectBackAtSectionOrTop = async (page: Page, slug: string | null): Promise<void> => {
		await page.setViewportSize(scrollingWindow.viewport);
		await page.goBack();
		await expect(page).toHaveURL(
			new RegExp(`/legal(\\?page=\\d+)?${slug === null ? '' : `#${slug}`}$`),
		);
		await expect(output(page).locator(`section#${section.slug}`)).toBeAttached();
		await expect(page.locator('.terminal')).toHaveAttribute('data-screens', 'scroll');
		const place = (): Promise<number> =>
			page.evaluate(
				(id) =>
					Math.round(
						id === null
							? window.scrollY
							: (document.getElementById(id)?.getBoundingClientRect().top ?? Number.NaN),
					),
				slug,
			);
		const label = slug === null ? 'the top of the page' : 'the section at the top of the window';
		await expect.poll(place, { message: label }).toBe(0);
		await nextFrames(page);
		expect(await place(), `${label}, where it stays`).toBe(0);
		expect(
			await focusOnDocumentOrDisplay(page),
			'focus on the document, where the browser leaves it, or on the display',
		).toBe(true);
	};

	for (const atFragment of [false, true]) {
		test(`Back to the entry that /legal${atFragment ? ' at a fragment' : ''} was loaded in while split, left by a link of the menu, starts at ${atFragment ? 'its section' : 'the top'} once /legal scrolls`, async ({
			page,
		}) => {
			const terminal = page.locator('.terminal');
			await page.setViewportSize(scrollingWindow.viewport);
			await page.goto(atFragment ? sectionAddress : '/legal');
			await waitForTerminal(page);
			await expect(terminal).toHaveAttribute('data-screens', 'scroll');
			// A place away from the top and from the section, kept for the entry as the document is hidden.
			await page.evaluate(() => window.scrollTo(0, 300));
			await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(300);
			await nextFrames(page);
			await page.goto('/robots.txt');
			// The document is loaded again into the entry while /legal is split.
			await page.setViewportSize({ width: 1280, height: 800 });
			await page.goBack();
			await waitForTerminal(page);
			await expect(terminal).toHaveAttribute('data-screens', 'fit');
			await followMenuToSkills(page);
			await expectBackAtSectionOrTop(page, atFragment ? section.slug : null);
		});
	}

	test('Back to the entry of a link of the contents that a resize split at the top of /legal, left by a link of the menu, starts at its section once /legal scrolls', async ({
		page,
	}) => {
		const terminal = page.locator('.terminal');
		await page.setViewportSize(scrollingWindow.viewport);
		await page.goto('/legal');
		await waitForTerminal(page);
		await expect(terminal).toHaveAttribute('data-screens', 'scroll');
		await output(page).locator(`.toc a[href="#${section.slug}"]`).focus();
		await page.keyboard.press('Enter');
		await expect(output(page).locator(`section#${section.slug}`)).toBeFocused();
		// Back at the top, where a resize that splits the page does not scroll it.
		await page.evaluate(() => window.scrollTo(0, 0));
		await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(0);
		await nextFrames(page);
		await page.setViewportSize({ width: 1280, height: 800 });
		await expect(terminal).toHaveAttribute('data-screens', 'fit');
		await expect(page, 'split, the screen of the section').toHaveURL(
			new RegExp(`/legal\\?page=\\d+#${section.slug}$`),
		);
		await followMenuToSkills(page);
		await expectBackAtSectionOrTop(page, section.slug);
	});

	test('Back and Forward keep focus on the screen shown when /legal is split', async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto('/legal');
		await waitForTerminal(page);
		await expect(page.locator('.terminal')).toHaveAttribute('data-screens', 'fit');
		const target = (slug: string): Locator => output(page).locator(`section#${slug}`);
		const follow = async (slug: string): Promise<string> => {
			await output(page).locator(`.toc a[href="#${slug}"]`).focus();
			await page.keyboard.press('Enter');
			await expect(target(slug)).toBeFocused();
			return (await pagerPosition(page).textContent()) ?? '';
		};
		const screen = await follow(section.slug);
		expect(screen, 'the section is on a later screen').not.toMatch(/^1\//);
		const firstScreen = await follow(first.slug);
		expect(firstScreen, 'the first section is on another screen').not.toBe(screen);
		const firstBlock = output(page).locator('[data-block][data-screen-start]');

		await page.goBack();
		await expect(pagerPosition(page)).toHaveText(screen);
		await expectFocusOnDisplay(page, 'after Back to a fragment');
		await expect(target(section.slug), 'after Back to a fragment, its target').toBeFocused();

		await page.goBack();
		await expect(pagerPosition(page)).toHaveText(/^1\//);
		await expectFocusOnDisplay(page, 'after Back to no fragment');
		await expect(firstBlock, 'after Back to no fragment, the first block shown').toBeFocused();

		await page.goForward();
		await expect(pagerPosition(page)).toHaveText(screen);
		await expectFocusOnDisplay(page, 'after Forward to a fragment');
		await expect(target(section.slug), 'after Forward to a fragment, its target').toBeFocused();

		await page.goForward();
		await expect(pagerPosition(page)).toHaveText(firstScreen);
		await expectFocusOnDisplay(page, 'after Forward to another fragment');
		await expect(target(first.slug), 'after Forward to another fragment, its target').toBeFocused();
	});

	for (const { name, viewport, mode } of windows) {
		test(`fragments typed in the address bar one after another at ${name} show their section, focused on the display, and Tab goes on from there`, async ({
			page,
		}) => {
			await page.setViewportSize(viewport);
			await page.goto(sectionAddress);
			await waitForTerminal(page);
			await expect(page.locator('.terminal')).toHaveAttribute('data-screens', mode);
			const link = output(page).locator(`section#${section.slug} a`).first();
			await link.focus();
			await expect(link).toBeInViewport();
			for (const slug of [first.slug, before.slug]) {
				await typeFragment(page, slug);
				const label = `#${slug} typed`;
				const target = output(page).locator(`section#${slug}`);
				await expect(target.locator('h2'), `${label}: its section shown`).toBeInViewport();
				await expectFocusOnDisplay(page, label);
				await expect(target, `${label}: focus on its section`).toBeFocused();
				await expectTabGoesOn(page, label);
			}
			// The entry of the first fragment typed, reached again: Back keeps focus on the display.
			await page.goBack();
			await expect(
				output(page).locator(`section#${first.slug} h2`),
				'after Back, the section of the first fragment typed',
			).toBeInViewport();
			await expectFocusOnDisplay(page, 'after Back to the first fragment typed');
		});
	}

	const visibleFocus = [
		{ name: 'the command line', locate: commandInput },
		{
			name: 'a link of the menu',
			locate: (page: Page): Locator => page.locator('nav.menu a').first(),
		},
	];
	for (const { name, locate } of visibleFocus) {
		test(`Forward to the entry of a fragment typed in the address bar leaves focus the visitor can see where it is, on ${name}, when /legal is split`, async ({
			page,
		}) => {
			// Where focus is as the browser reports Back or Forward, before any script of the page hears of it.
			await page.addInitScript(() => {
				window.addEventListener(
					'popstate',
					() => {
						window.e2eFocusAtPop = document.activeElement;
					},
					{ capture: true },
				);
			});
			await page.setViewportSize({ width: 1280, height: 800 });
			await page.goto('/legal');
			await waitForTerminal(page);
			await expect(page.locator('.terminal')).toHaveAttribute('data-screens', 'fit');
			await typeFragment(page, section.slug);
			const target = output(page).locator(`section#${section.slug}`);
			await expect(target, 'the typed fragment, its section').toBeFocused();
			const screen = (await pagerPosition(page).textContent()) ?? '';
			expect(screen, 'the section is on a later screen').not.toMatch(/^1\//);

			await page.goBack();
			await expect(pagerPosition(page)).toHaveText(/^1\//);
			await expectFocusOnDisplay(page, 'after Back');
			const focused = locate(page);
			await focused.focus();
			await expect(focused).toBeInViewport();

			await page.goForward();
			await expect(pagerPosition(page), 'Forward shows the screen of the section').toHaveText(
				screen,
			);
			await nextFrames(page);
			if (await focused.evaluate((element) => window.e2eFocusAtPop === element)) {
				await expect(focused, `after Forward, ${name} keeps focus`).toBeFocused();
			} else {
				// Firefox and WebKit move focus to the document as they return to the entry's fragment.
				await expect(
					target,
					'after Forward, focus moved to the document goes to the section',
				).toBeFocused();
			}
			await expectFocusOnDisplay(page, 'after Forward');
		});
	}

	/**
	 * Opens `/legal` at the fragment of `section` with the client entry held,
	 * presses Tab, then lets the client entry arrive; returns the element Tab
	 * moved focus to. Tab moves focus on from the start of the page, the skip
	 * link, or from the fragment's target once the browser has scrolled to it.
	 * Scrolling there clears focus, in Chromium and WebKit once the page has
	 * been parsed, and in Firefox as late as the load event, which it does on
	 * every load once the layout has been read before.
	 */
	async function tabBeforeLoad(page: Page): Promise<JSHandle<Element | null>> {
		await readLayoutWhenParsed(page);
		await recordFocusOfFirstKey(page);
		const release = await holdClientEntry(page);
		await page.goto(sectionAddress, { waitUntil: 'domcontentloaded' });
		await page.keyboard.press('Tab');
		const reached = await page.evaluateHandle(() =>
			window.focusedByFirstKey instanceof Element ? window.focusedByFirstKey : null,
		);
		expect(
			await reached.evaluate((element) => element !== null && element !== document.body),
			'Tab reached an element',
		).toBe(true);
		release();
		return reached;
	}

	/** Where focus is once the page has loaded, after Tab moved it before. */
	type FocusOutcome =
		| 'where Tab moved it'
		| 'on the first block of the screen shown, Tab having moved it to a hidden screen'
		| 'on the section of the address, Tab having moved it off the display'
		| 'elsewhere';

	/**
	 * Waits for the page to load and be laid out in `mode`, expects focus on
	 * the display, and tells where it is: where Tab moved it (`reached`), or
	 * where the focus rule moves it from there. Which element Tab reaches
	 * depends on whether the browser had scrolled to the section by then: the
	 * skip link, which shows at the top of the page only while it has focus, or
	 * the link after the section.
	 */
	async function focusOnceLoaded(
		page: Page,
		mode: string,
		reached: JSHandle<Element | null>,
	): Promise<FocusOutcome> {
		await page.waitForLoadState('load');
		await waitForTerminal(page);
		await expect(page.locator('.terminal')).toHaveAttribute('data-screens', mode);
		await nextFrames(page);
		await expectFocusOnDisplay(page, 'once the page has loaded');
		return page.evaluate((element): FocusOutcome => {
			const active = document.activeElement;
			if (active === element) {
				return 'where Tab moved it';
			}
			if (!(element instanceof HTMLElement) || active === null) {
				return 'elsewhere';
			}
			if (element.closest('[data-screen-hidden]') !== null) {
				return active.matches('[data-block][data-screen-start]')
					? 'on the first block of the screen shown, Tab having moved it to a hidden screen'
					: 'elsewhere';
			}
			if (!active.matches(':target')) {
				return 'elsewhere';
			}
			element.focus({ preventScroll: true });
			const box = element.getBoundingClientRect();
			return box.bottom <= 0 || box.top >= window.innerHeight
				? 'on the section of the address, Tab having moved it off the display'
				: 'elsewhere';
		}, reached);
	}

	test('a page loaded at a fragment and split into screens keeps focus on the display, where Tab moved it before the page had loaded', async ({
		page,
	}) => {
		// The page is split into screens: the skip link stays at the top of the window.
		await page.setViewportSize({ width: 1280, height: 800 });
		const reached = await tabBeforeLoad(page);
		expect([
			'where Tab moved it',
			'on the first block of the screen shown, Tab having moved it to a hidden screen',
		]).toContain(await focusOnceLoaded(page, 'fit', reached));
	});

	test('a page loaded at a fragment that scrolls keeps focus on the display, where Tab moved it or on its section', async ({
		page,
	}) => {
		// The page scrolls rather than being split: scrolled to the section, it leaves the skip link,
		// at its top, off the display.
		const { viewport, mode } = scrollingWindow;
		await page.setViewportSize(viewport);
		const reached = await tabBeforeLoad(page);
		expect([
			'where Tab moved it',
			'on the section of the address, Tab having moved it off the display',
		]).toContain(await focusOnceLoaded(page, mode, reached));
	});

	test('a page loaded at a fragment that scrolls keeps focus on the display when the page is laid out before it has loaded', async ({
		page,
	}) => {
		// The application lays the page out, scrolled to the section, before the load event; the
		// inline script of <head> gives focus back after that event.
		const { viewport, mode } = scrollingWindow;
		await page.setViewportSize(viewport);
		const releaseLoad = await holdLoad(page);
		const reached = await tabBeforeLoad(page);
		await page.waitForFunction(() => window.jaStart?.started === true);
		await expect(page.locator('.terminal')).toHaveAttribute('data-screens', mode);
		expect(await page.evaluate(() => document.readyState), 'the page is still loading').not.toBe(
			'complete',
		);
		releaseLoad();
		expect([
			'where Tab moved it',
			'on the section of the address, Tab having moved it off the display',
		]).toContain(await focusOnceLoaded(page, mode, reached));
	});

	for (const { name, viewport } of windows.filter(({ mode }) => mode === 'fit')) {
		test(`a page loaded at a fragment and split into screens before it has loaded keeps focus on the display after three Tabs, at ${name}`, async ({
			page,
		}) => {
			// In Firefox the third Tab reaches a link of the contents, which the split puts on a hidden
			// screen: the first block of the screen shown takes focus until it loses it, which it does
			// when Firefox clears focus at the load event, and no longer takes focus then.
			await page.setViewportSize(viewport);
			await readLayoutWhenParsed(page);
			const releaseLoad = await holdLoad(page);
			const release = await holdClientEntry(page);
			await page.goto(sectionAddress, { waitUntil: 'domcontentloaded' });
			for (let tab = 0; tab < 3; tab += 1) {
				await page.keyboard.press('Tab');
			}
			release();
			await page.waitForFunction(() => window.jaStart?.started === true);
			await expect(page.locator('.terminal')).toHaveAttribute('data-screens', 'fit');
			await nextFrames(page);
			expect(await page.evaluate(() => document.readyState), 'the page is still loading').not.toBe(
				'complete',
			);
			releaseLoad();
			await page.waitForLoadState('load');
			await nextFrames(page);
			await expectFocusOnDisplay(page, 'once the page has loaded');
			await expectTabGoesOn(page, 'once the page has loaded');
		});
	}

	test('a page loaded at a fragment shows its section and leaves focus to the browser', async ({
		page,
	}) => {
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto(`/legal#${section.slug}`);
		await waitForTerminal(page);
		await expect(page.locator('.terminal')).toHaveAttribute('data-screens', 'fit');
		const target = output(page).locator(`section#${section.slug}`);
		await expect(target.locator('h2')).toBeInViewport();
		await expect(pagerPosition(page)).not.toHaveText(/^1\//);
		await expect(target).not.toBeFocused();
		await expect(target).not.toHaveAttribute('tabindex');
	});
});

test.describe('focus on the output before the page is split', () => {
	// Until the first split the output scrolls on its own: Firefox lets Tab focus it after the
	// skip link, where Chromium and WebKit go on to the first link of the output. Once the page is
	// split or scrolls, the output no longer scrolls.
	const windows = [
		{ name: '1280x800', viewport: { width: 1280, height: 800 }, mode: 'fit' },
		{
			name: '640x360, where /legal scrolls',
			viewport: { width: 640, height: 360 },
			mode: 'scroll',
		},
	];
	for (const { name, viewport, mode } of windows) {
		test(`focus that Tab moved before the page was split stays on the display once it is, at ${name}`, async ({
			page,
			browserName,
		}) => {
			await page.setViewportSize(viewport);
			const release = await holdClientEntry(page);
			await page.goto('/legal', { waitUntil: 'domcontentloaded' });
			await page.waitForFunction(() => {
				const element = document.querySelector('[data-output]');
				return element !== null && element.scrollHeight > element.clientHeight;
			});
			await page.keyboard.press('Tab');
			await page.keyboard.press('Tab');
			expect(
				await page.evaluate(() => document.activeElement?.matches('[data-output]') === true),
				'Tab reached the output',
			).toBe(browserName === 'firefox');
			release();
			await page.waitForLoadState('load');
			await waitForTerminal(page);
			await expect(page.locator('.terminal')).toHaveAttribute('data-screens', mode);
			await nextFrames(page);
			await expectFocusOnDisplay(page, 'once the page is laid out');
		});
	}
});
