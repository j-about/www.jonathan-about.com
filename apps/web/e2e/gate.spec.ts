import type { Locator, Page } from '@playwright/test';
import { expect, INTRO_SEEN_COOKIE, test } from './support/fixtures.ts';
import { SEED } from './support/seed.ts';
import { stackEnvironment } from './support/stack.ts';
import { announcer, PROMPT, pagePrompt, statusBar, waitForTerminal } from './support/terminal.ts';

const { webUrl: baseURL } = stackEnvironment();

test.use({ introSeen: false });

function gate(page: Page): Locator {
	return page.getByRole('region', { name: SEED.siteName });
}

function connectButton(page: Page): Locator {
	return gate(page).getByRole('button', { name: SEED.labels.gateConnect });
}

function skipButton(page: Page): Locator {
	return gate(page).getByRole('button', { name: SEED.labels.skipIntro });
}

function gateSoundToggle(page: Page): Locator {
	return gate(page).getByRole('button', { name: SEED.labels.sound });
}

/** Expects the gate to be gone, the terminal shown and the intro marked as seen. */
async function expectTerminalShown(page: Page): Promise<void> {
	await expect(page.locator('html')).not.toHaveAttribute('data-gate');
	await expect(gate(page)).toHaveCount(0);
	await expect(page.getByRole('main')).toBeVisible();
	const cookies = await page.context().cookies();
	const marker = cookies.find((cookie) => cookie.name === INTRO_SEEN_COOKIE.name);
	expect(marker?.value).toBe(INTRO_SEEN_COOKIE.value);
	expect(marker?.expires, 'a session cookie').toBe(-1);
}

test.describe('gate', () => {
	test('a first visit shows the gate over the page, connect focused', async ({ page }) => {
		await page.goto('/skills');
		await waitForTerminal(page);
		await expect(page.locator('html')).toHaveAttribute('data-gate', '');
		await expect(connectButton(page)).toBeFocused();
		await expect(skipButton(page)).toBeVisible();
		await expect(gateSoundToggle(page)).toHaveAttribute('aria-pressed', 'true');
		await expect(page.locator('.terminal')).toBeHidden();
		await expect(pagePrompt(page)).toHaveText(`${PROMPT} cd skills`);
	});

	test('the gate shows before the application runs and keeps an early key', async ({ page }) => {
		const { promise: scriptsHeld, resolve: releaseScripts } = Promise.withResolvers<void>();
		await page.route(/\/assets\/entry\.client-[^/]+\.js$/, async (route) => {
			await scriptsHeld;
			await route.continue();
		});
		await page.goto('/', { waitUntil: 'commit' });
		await expect(skipButton(page)).toBeVisible();
		await expect(connectButton(page)).toBeVisible();
		await expect(page.locator('.terminal')).toBeHidden();
		await page.keyboard.press('Escape');
		expect(await page.evaluate(() => window.jaGate?.actions ?? [])).toEqual(['skip']);
		releaseScripts();
		await expectTerminalShown(page);
	});

	test('Enter connects; without an intro engine the page shows at once', async ({ page }) => {
		await page.goto('/');
		await waitForTerminal(page);
		await page.keyboard.press('Enter');
		await expectTerminalShown(page);
		await expect(page.getByRole('main')).toBeFocused();
		await expect(announcer(page)).toHaveText(await page.title());
	});

	test('Escape skips the gate', async ({ page }) => {
		await page.goto('/education');
		await waitForTerminal(page);
		await page.keyboard.press('Escape');
		await expectTerminalShown(page);
		await expect(page).toHaveURL('/education');
	});

	test('the controls are reachable with Tab and work with the keyboard', async ({ page }) => {
		await page.goto('/');
		await waitForTerminal(page);
		await expect(connectButton(page)).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(skipButton(page)).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(gateSoundToggle(page)).toBeFocused();
		await page.keyboard.press('Space');
		await expect(gateSoundToggle(page)).toHaveAttribute('aria-pressed', 'false');
		await page.keyboard.press('Shift+Tab');
		await expect(skipButton(page)).toBeFocused();
		await page.keyboard.press('Enter');
		await expectTerminalShown(page);
	});

	test('the sound choice made on the gate is kept', async ({ page }) => {
		await page.goto('/');
		await waitForTerminal(page);
		await gateSoundToggle(page).click();
		await expect(gateSoundToggle(page)).toHaveAttribute('aria-pressed', 'false');
		expect(await page.evaluate(() => localStorage.getItem('ja:sound'))).toBe('off');
		await skipButton(page).click();
		await expectTerminalShown(page);
		await expect(statusBar(page).getByRole('button', { name: SEED.labels.sound })).toHaveAttribute(
			'aria-pressed',
			'false',
		);
	});

	test('the gate shows once per browser session', async ({ page, browser }) => {
		await page.goto('/');
		await waitForTerminal(page);
		await skipButton(page).click();
		await expectTerminalShown(page);

		await page.reload();
		await waitForTerminal(page);
		await expect(page.locator('html')).not.toHaveAttribute('data-gate');
		await expect(gate(page)).toHaveCount(0);
		await page.goto('/contact');
		await expect(page.getByRole('main')).toBeVisible();
		await expect(gate(page)).toHaveCount(0);

		const nextSession = await browser.newContext({ baseURL });
		try {
			const nextPage = await nextSession.newPage();
			await nextPage.goto('/contact');
			await expect(gate(nextPage)).toBeVisible();
		} finally {
			await nextSession.close();
		}
	});

	test('with reduced motion the cursor does not blink', async ({ page }) => {
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.goto('/');
		await waitForTerminal(page);
		const animation = await page
			.locator('.gate-cursor')
			.evaluate((cursor) => getComputedStyle(cursor).animationName);
		expect(animation).toBe('none');
	});
});

test.describe('pages without the gate', () => {
	test('crawlers get the page', async ({ browser }) => {
		const context = await browser.newContext({
			baseURL,
			userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
		});
		try {
			const page = await context.newPage();
			const response = await page.goto('/skills');
			expect(await response?.text()).not.toContain('jaGate');
			await expect(page.locator('html')).not.toHaveAttribute('data-gate');
			await expect(gate(page)).toHaveCount(0);
			await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
		} finally {
			await context.close();
		}
	});

	test('without JavaScript the page shows as it is', async ({ browser }) => {
		const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
		try {
			const page = await context.newPage();
			await page.goto('/skills');
			await expect(page.locator('html')).not.toHaveAttribute('data-gate');
			await expect(gate(page)).toBeHidden();
			await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
			await expect(pagePrompt(page)).toHaveText(`${PROMPT} cd skills`);
		} finally {
			await context.close();
		}
	});
});
