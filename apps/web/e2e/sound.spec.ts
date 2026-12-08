import type { Locator, Page } from '@playwright/test';
import { expect, test } from './support/fixtures.ts';
import { SEED } from './support/seed.ts';
import { statusBar, waitForTerminal } from './support/terminal.ts';

declare global {
	interface Window {
		/** Every AudioContext the page has created. */
		audioContexts?: AudioContext[];
	}
}

/** Records the audio contexts the page creates. */
async function recordAudioContexts(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const contexts: AudioContext[] = [];
		window.audioContexts = contexts;
		const NativeAudioContext = window.AudioContext;
		window.AudioContext = class extends NativeAudioContext {
			constructor(options?: AudioContextOptions) {
				super(options);
				contexts.push(this);
			}
		};
	});
}

async function audioStates(page: Page): Promise<readonly string[]> {
	return page.evaluate(() => (window.audioContexts ?? []).map((context) => context.state));
}

/** Makes the document report `hidden` and fires `visibilitychange`. */
async function setHidden(page: Page, hidden: boolean): Promise<void> {
	await page.evaluate((value) => {
		Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
		Object.defineProperty(document, 'visibilityState', {
			configurable: true,
			get: () => (value ? 'hidden' : 'visible'),
		});
		document.dispatchEvent(new Event('visibilitychange'));
	}, hidden);
}

function soundToggle(page: Page): Locator {
	return statusBar(page).getByRole('button', { name: SEED.labels.sound });
}

test.describe('sound', () => {
	test('nothing plays before the first interaction; the hum lasts across pages', async ({
		page,
	}) => {
		await recordAudioContexts(page);
		await page.goto('/');
		await waitForTerminal(page);
		await page.waitForTimeout(300);
		expect(await audioStates(page), 'no audio context before an interaction').toEqual([]);

		await page.locator('main h1').click();
		await expect.poll(() => audioStates(page)).toEqual(['running']);

		await page.getByRole('navigation').getByRole('link', { name: 'skills', exact: true }).click();
		await expect(page).toHaveURL('/skills');
		await page.getByRole('navigation').getByRole('link', { name: 'contact', exact: true }).click();
		await expect(page).toHaveURL('/contact');
		expect(await audioStates(page), 'the same context after navigation').toEqual(['running']);
	});

	test('after a reload the sound resumes on the next click or key', async ({ page }) => {
		await recordAudioContexts(page);
		await page.goto('/');
		await waitForTerminal(page);
		await page.locator('main h1').click();
		await expect.poll(() => audioStates(page)).toEqual(['running']);
		await page.reload();
		await waitForTerminal(page);
		expect(await audioStates(page)).toEqual([]);
		await page.keyboard.press('a');
		await expect.poll(() => audioStates(page)).toEqual(['running']);
	});

	test('audio is suspended while the tab is hidden', async ({ page }) => {
		await recordAudioContexts(page);
		await page.goto('/');
		await waitForTerminal(page);
		await page.locator('main h1').click();
		await expect.poll(() => audioStates(page)).toEqual(['running']);
		await setHidden(page, true);
		await expect.poll(() => audioStates(page)).toEqual(['suspended']);
		await setHidden(page, false);
		await expect.poll(() => audioStates(page)).toEqual(['running']);
	});

	test('the toggle is on by default, pressed state included, and remembered', async ({ page }) => {
		await page.goto('/');
		await waitForTerminal(page);
		const toggle = soundToggle(page);
		await expect(toggle).toHaveAttribute('aria-pressed', 'true');
		await expect(toggle).toContainText('on');
		await toggle.click();
		await expect(toggle).toHaveAttribute('aria-pressed', 'false');
		await expect(toggle).toContainText('off');
		expect(await page.evaluate(() => localStorage.getItem('ja:sound'))).toBe('off');
		await page.reload();
		await waitForTerminal(page);
		await expect(soundToggle(page)).toHaveAttribute('aria-pressed', 'false');
		await soundToggle(page).focus();
		await page.keyboard.press('Enter');
		await expect(soundToggle(page)).toHaveAttribute('aria-pressed', 'true');
		expect(await page.evaluate(() => localStorage.getItem('ja:sound'))).toBe('on');
	});
});
