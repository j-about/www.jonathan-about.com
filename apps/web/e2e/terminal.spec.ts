import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures.ts';
import { SEED } from './support/seed.ts';
import {
	announcer,
	expectFocusOnDisplay,
	output,
	PROMPT,
	pagePrompt,
	statusBar,
	waitForTerminal,
} from './support/terminal.ts';

/** Longest a page change may take, typing and printing included. */
const PAGE_CHANGE_MS = 400;

declare global {
	interface Window {
		/** End times (ms) of the animations started with `Element.animate`. */
		animationEndTimes?: number[];
	}
}

/** Records the end time of every animation the page starts. */
async function recordAnimations(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const endTimes: number[] = [];
		window.animationEndTimes = endTimes;
		const animate = Element.prototype.animate;
		Element.prototype.animate = function (this: Element, ...args: Parameters<Element['animate']>) {
			const animation = animate.apply(this, args);
			const end = animation.effect?.getComputedTiming().endTime;
			endTimes.push(typeof end === 'number' ? end : Number.POSITIVE_INFINITY);
			return animation;
		};
	});
}

async function runningAnimations(page: Page): Promise<number> {
	return page.evaluate(
		() => document.getAnimations().filter((animation) => animation.playState === 'running').length,
	);
}

function seoTitle(route: string): string {
	const entry = SEED.pages.find((candidate) => candidate.route === route);
	if (entry === undefined) {
		throw new Error(`seed has no page ${route}`);
	}
	return entry.seoTitle;
}

test.describe('page change', () => {
	test('types the command, then prints the output, within 400 ms', async ({ page }) => {
		await recordAnimations(page);
		await page.goto('/');
		await waitForTerminal(page);
		expect(await page.evaluate(() => window.animationEndTimes?.length)).toBe(0);

		await page.getByRole('navigation').getByRole('link', { name: 'skills', exact: true }).click();
		await page.waitForFunction(() =>
			document.getAnimations().some((animation) => animation.playState === 'running'),
		);
		const during = await page.evaluate(() => ({
			heading: document.querySelector('main h1')?.textContent ?? null,
			hidden: document.querySelector('main [aria-hidden="true"] h1') !== null,
		}));
		expect(during.heading, 'the new output is in the document at once').not.toBeNull();
		expect(during.hidden).toBe(false);
		await expect(pagePrompt(page)).toHaveText(`${PROMPT} cd skills`);

		const endTimes = await page.evaluate(() => window.animationEndTimes ?? []);
		expect(endTimes.length).toBeGreaterThan(0);
		expect(Math.max(...endTimes)).toBeLessThanOrEqual(PAGE_CHANGE_MS);
		await expect.poll(() => runningAnimations(page)).toBe(0);
	});

	test('a key press completes the page change', async ({ page }) => {
		await page.goto('/');
		await waitForTerminal(page);
		await page
			.getByRole('navigation')
			.getByRole('link', { name: 'education', exact: true })
			.click();
		await page.waitForFunction(() =>
			document.getAnimations().some((animation) => animation.playState === 'running'),
		);
		const running = await page.evaluate(() => {
			document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }));
			return document.getAnimations().filter((animation) => animation.playState === 'running')
				.length;
		});
		expect(running).toBe(0);
	});

	test('a click completes the page change', async ({ page }) => {
		await page.goto('/');
		await waitForTerminal(page);
		await page.getByRole('navigation').getByRole('link', { name: 'contact', exact: true }).click();
		await page.waitForFunction(() =>
			document.getAnimations().some((animation) => animation.playState === 'running'),
		);
		const running = await page.evaluate(() => {
			document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
			return document.getAnimations().filter((animation) => animation.playState === 'running')
				.length;
		});
		expect(running).toBe(0);
	});

	test('with reduced motion the new page shows at once', async ({ page }) => {
		await recordAnimations(page);
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.goto('/');
		await waitForTerminal(page);
		await page.getByRole('navigation').getByRole('link', { name: 'skills', exact: true }).click();
		await expect(pagePrompt(page)).toHaveText(`${PROMPT} cd skills`);
		expect(await page.evaluate(() => window.animationEndTimes ?? [])).toEqual([]);
	});

	test('the new page is announced; focus stays on the menu link used', async ({ page }) => {
		await page.goto('/');
		await waitForTerminal(page);
		const link = page.getByRole('navigation').getByRole('link', { name: 'skills', exact: true });
		await link.focus();
		await page.keyboard.press('Enter');
		await expect(page).toHaveURL('/skills');
		await expect(announcer(page)).toHaveText(seoTitle('/skills'));
		await expect(link).toBeFocused();
		await expect(link).toHaveAttribute('aria-current', 'page');
	});

	test('a menu link that the new page leaves below the window hands focus to the main area, at 400 % zoom', async ({
		page,
	}) => {
		// A 1280x800 window at 400 %: every page scrolls, the menu after the output.
		await page.setViewportSize({ width: 320, height: 200 });
		await page.goto('/');
		await waitForTerminal(page);
		const link = page.getByRole('navigation').getByRole('link', { name: 'contact', exact: true });
		await link.focus();
		await expect(link).toBeInViewport();
		await page.keyboard.press('Enter');
		await expect(page).toHaveURL('/contact');
		await expect(announcer(page)).toHaveText(seoTitle('/contact'));
		await expect(link, 'the new page starts at its top').not.toBeInViewport();
		await expect(page.getByRole('main')).toBeFocused();
		await expectFocusOnDisplay(page, 'after the page change');
	});

	test('a link outside the output moves focus to the new page', async ({ page }) => {
		await page.goto('/');
		await waitForTerminal(page);
		const legal = statusBar(page).getByRole('link', { name: SEED.labels.legal });
		await legal.focus();
		await page.keyboard.press('Enter');
		await expect(page).toHaveURL('/legal');
		await expect(page.getByRole('main')).toBeFocused();
		await expect(announcer(page)).toHaveText(seoTitle('/legal'));
	});
});

test.describe('keyboard', () => {
	test('Tab reaches the skip link, the output, the menu, the command line and the status bar', async ({
		page,
	}) => {
		await page.goto('/contact');
		await waitForTerminal(page);
		const order: string[] = [];
		for (let step = 0; step < 40; step += 1) {
			await page.keyboard.press('Tab');
			const name = await page.evaluate(() => {
				const areas: readonly (readonly [string, string])[] = [
					['skip-link', '.skip-link'],
					['output', 'main > .output'],
					['menu', 'nav'],
					['command-line', '.command-line'],
					['status-bar', '.status-bar'],
				];
				const active = document.activeElement;
				if (active === null || active === document.body) {
					return 'body';
				}
				const area = areas.find(([, selector]) => active.closest(selector) !== null);
				return area === undefined ? 'other' : area[0];
			});
			if (order.at(-1) !== name) {
				order.push(name);
			}
			if (name === 'status-bar' && order.includes('command-line')) {
				break;
			}
		}
		expect(order.slice(0, 5)).toEqual([
			'skip-link',
			'output',
			'menu',
			'command-line',
			'status-bar',
		]);
	});

	test('the menu works with the keyboard', async ({ page }) => {
		await page.goto('/');
		await waitForTerminal(page);
		const projects = page
			.getByRole('navigation')
			.getByRole('link', { name: 'projects', exact: true });
		await projects.focus();
		await expect(projects).toBeFocused();
		await page.keyboard.press('Enter');
		await expect(page).toHaveURL('/projects');
		await expect(pagePrompt(page)).toHaveText(`${PROMPT} cd projects`);
	});

	test('status bar buttons work with Enter and Space', async ({ page }) => {
		await page.setViewportSize({ width: 320, height: 568 });
		await page.goto('/skills');
		await waitForTerminal(page);
		const next = statusBar(page).getByRole('button', { name: SEED.labels.next });
		const previous = statusBar(page).getByRole('button', { name: SEED.labels.previous });
		await expect(previous).toBeDisabled();
		await next.focus();
		await page.keyboard.press('Enter');
		await expect(page).toHaveURL('/skills?page=2');
		await expect(previous).toBeEnabled();
		await previous.focus();
		await page.keyboard.press('Space');
		await expect(page).toHaveURL('/skills');
		await expect(previous).toBeFocused();
		await expect(previous).toBeDisabled();
	});

	test('the output region is focusable after the skip link', async ({ page }) => {
		await page.goto('/skills');
		await waitForTerminal(page);
		await page.keyboard.press('Tab');
		await page.keyboard.press('Enter');
		await expect(page.getByRole('main')).toBeFocused();
		await expect(output(page)).toBeVisible();
	});
});
