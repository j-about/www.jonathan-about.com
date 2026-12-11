import { SMALLEST_VIEWPORT } from '@jonathan-about/shared/terminal';
import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures.ts';
import { SEED } from './support/seed.ts';
import {
	CONTENT_PATHS,
	commandInput,
	nextFrames,
	pagerPosition,
	runCommand,
	TEXT_SPACING_CSS,
	waitForTerminal,
} from './support/terminal.ts';

interface Target {
	readonly name: string;
	readonly width: number;
	readonly height: number;
}

/** Window sizes measured with a mouse: the narrowest supported and a desktop window. */
const POINTER_SIZES = [
	{ width: 320, height: 568 },
	{ width: 1280, height: 800 },
] as const;

/** Whether the page's primary pointer is a finger. */
async function isTouchScreen(page: Page): Promise<boolean> {
	return page.evaluate(() => window.matchMedia('(pointer: coarse)').matches);
}

/**
 * Every link, button and field laid out on the screen shown, the skip link
 * included: what is in a hidden screen is measured on its own screen.
 */
async function targets(page: Page): Promise<readonly Target[]> {
	return page.evaluate(() =>
		[...document.querySelectorAll('a[href], button, input, select, textarea, summary')]
			.filter(
				(element) =>
					element.getClientRects().length > 0 && element.closest('[data-screen-hidden]') === null,
			)
			.map((element) => {
				const box = element.getBoundingClientRect();
				const label = element.getAttribute('aria-label') ?? element.textContent ?? '';
				return { name: label.trim(), width: box.width, height: box.height };
			}),
	);
}

async function expectTargets(page: Page, label: string): Promise<void> {
	const minimum = (await isTouchScreen(page)) ? 44 : 24;
	const measured = await targets(page);
	expect(measured.length, `${label}: controls found`).toBeGreaterThan(0);
	for (const target of measured) {
		expect(target.height, `${label}: height of ${target.name}`).toBeGreaterThanOrEqual(minimum);
		expect(target.width, `${label}: width of ${target.name}`).toBeGreaterThanOrEqual(minimum);
	}
}

/** Checks the targets of every screen of `path`. */
async function expectTargetsOfEveryScreen(page: Page, path: string, size: string): Promise<void> {
	await page.goto(path);
	await waitForTerminal(page);
	const count = Number((await pagerPosition(page).textContent())?.split('/')[1] ?? '1');
	for (let screen = 1; screen <= count; screen += 1) {
		if (screen > 1) {
			await page.goto(`${path}?page=${screen}`);
			await waitForTerminal(page);
		}
		await expectTargets(page, `${path} screen ${screen} at ${size}`);
	}
}

/** The log after commands whose output holds links and buttons, and the completions. */
async function expectTargetsOfTheLog(page: Page, size: string): Promise<void> {
	await page.goto('/');
	await waitForTerminal(page);
	await page
		.getByRole('contentinfo')
		.getByRole('button', { name: SEED.labels.help, exact: true })
		.click();
	await expectTargets(page, `help at ${size}`);
	await runCommand(page, 'clear');
	await runCommand(page, 'foo');
	await runCommand(page, 'skils');
	await runCommand(page, 'ls');
	await expectTargets(page, `suggestions and ls at ${size}`);
	await commandInput(page).fill('c');
	await commandInput(page).press('Tab');
	await expect(page.locator('.completions button').first()).toBeVisible();
	await expectTargets(page, `completions at ${size}`);
}

test.describe('targets', () => {
	test('every link, button and field is at least 24 px wide and high, 44 px on touch screens', async ({
		page,
	}) => {
		test.setTimeout(240_000);
		const sizes = (await isTouchScreen(page)) ? [page.viewportSize()] : POINTER_SIZES;
		for (const size of sizes) {
			if (size === null) {
				throw new Error('the page has no viewport');
			}
			await page.setViewportSize(size);
			const name = `${size.width}x${size.height}`;
			for (const path of [...CONTENT_PATHS, '/nope']) {
				await expectTargetsOfEveryScreen(page, path, name);
			}
			await expectTargetsOfTheLog(page, name);
		}
	});

	test('they keep that size under WCAG text spacing, which sets a smaller line height', async ({
		page,
	}) => {
		if (!(await isTouchScreen(page))) {
			await page.setViewportSize(SMALLEST_VIEWPORT);
		}
		for (const path of CONTENT_PATHS) {
			await page.goto(path);
			await waitForTerminal(page);
			await page.addStyleTag({ content: TEXT_SPACING_CSS });
			await nextFrames(page);
			await expectTargets(page, `${path} under text spacing`);
		}
	});
});
