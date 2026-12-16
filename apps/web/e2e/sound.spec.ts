import type { Locator, Page } from '@playwright/test';
import {
	audioStates,
	audioWithHum,
	audioWithThumps,
	recordAudioContexts,
	setHidden,
} from './support/audio.ts';
import { expect, test } from './support/fixtures.ts';
import {
	clickEarly,
	clickGateBackground,
	connectButton,
	expectPageRevealed,
	gateSoundToggle,
	introLayer,
	skipButton,
	waitForApplicationGate,
} from './support/intro.ts';
import { SEED } from './support/seed.ts';
import { holdClientEntry } from './support/start.ts';
import {
	centreOn,
	expectPageShown,
	openUntouched,
	statusBar,
	waitForTerminal,
} from './support/terminal.ts';

function soundToggle(page: Page): Locator {
	return statusBar(page).getByRole('button', { name: SEED.labels.sound });
}

function menuLink(page: Page, name: string): Locator {
	return page.getByRole('navigation').getByRole('link', { name, exact: true });
}

/** The one audio context of the page, running the hum. */
const HUM_RUNNING = [{ state: 'running', hum: true }];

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

		await menuLink(page, 'skills').click();
		await expectPageShown(page, '/skills', 'cd skills');
		await menuLink(page, 'contact').click();
		await expectPageShown(page, '/contact', 'contact');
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

	test.describe('on a touch screen, after a full load', () => {
		test.skip(({ hasTouch }) => !hasTouch, 'a tap needs a touch screen');

		const taps: Record<string, { from: string; to: string; locate: (page: Page) => Locator }> = {
			'on the page': { from: '/skills', to: '/skills', locate: (page) => page.locator('main h1') },
			'on a menu link': { from: '/', to: '/skills', locate: (page) => menuLink(page, 'skills') },
		};
		for (const [where, { from, to, locate }] of Object.entries(taps)) {
			test(`the first tap ${where} resumes the hum`, async ({ page }) => {
				await recordAudioContexts(page);
				const point = await centreOn(page, from, locate);
				await openUntouched(page, from);
				await page.touchscreen.tap(point.x, point.y);
				await expect(page).toHaveURL(to);
				await expect.poll(() => audioWithHum(page)).toEqual(HUM_RUNNING);
			});
		}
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

test.describe('connecting', () => {
	test.use({ introSeen: false });

	test('a double click on connect plays the power-on thump once the audio runs', async ({
		page,
	}) => {
		await recordAudioContexts(page);
		await page.goto('/skills');
		await waitForApplicationGate(page);
		await connectButton(page).dblclick();
		await expect(introLayer(page)).toHaveCount(1);
		await expect.poll(() => audioWithThumps(page)).toEqual([{ state: 'running', thumps: 1 }]);
	});
});

test.describe('skipping the intro', () => {
	test.use({ introSeen: false });

	/**
	 * Ways to skip the gate, as the first interaction the website handles.
	 * Escape follows a click on the gate away from its buttons, which the
	 * website ignores: browsers do not count Escape as a user activation, so
	 * an Escape that is the visitor's very first interaction starts no audio.
	 */
	const ways: Record<string, (page: Page) => Promise<void>> = {
		'A click on Skip intro': (page) => clickEarly(skipButton(page)),
		Escape: async (page) => {
			await clickGateBackground(page);
			await page.keyboard.press('Escape');
		},
	};

	for (const [way, skip] of Object.entries(ways)) {
		test(`${way} before the application starts unlocks the sound: the hum starts`, async ({
			page,
		}) => {
			await recordAudioContexts(page);
			const release = await holdClientEntry(page);
			await page.goto('/skills', { waitUntil: 'commit' });
			await skip(page);
			expect(await page.evaluate(() => window.jaGate?.actions ?? [])).toEqual(['skip']);
			release();
			await expectPageRevealed(page);
			await expect.poll(() => audioWithHum(page)).toEqual(HUM_RUNNING);
		});

		test(`${way} once the application has started starts the hum`, async ({ page }) => {
			await recordAudioContexts(page);
			await page.goto('/skills');
			await waitForApplicationGate(page);
			await skip(page);
			await expectPageRevealed(page);
			await expect.poll(() => audioWithHum(page)).toEqual(HUM_RUNNING);
		});
	}

	test('with sound turned off before the application starts, skipping creates no audio context', async ({
		page,
	}) => {
		await recordAudioContexts(page);
		const release = await holdClientEntry(page);
		await page.goto('/skills', { waitUntil: 'commit' });
		await clickEarly(gateSoundToggle(page));
		await clickEarly(skipButton(page));
		expect(await page.evaluate(() => window.jaGate?.actions ?? [])).toEqual(['sound-off', 'skip']);
		release();
		await expectPageRevealed(page);
		await expect(soundToggle(page)).toHaveAttribute('aria-pressed', 'false');
		await page.locator('main h1').click();
		expect(await audioStates(page)).toEqual([]);
	});

	test('with sound off from an earlier visit, skipping creates no audio context', async ({
		page,
	}) => {
		await recordAudioContexts(page);
		await page.addInitScript(() => {
			localStorage.setItem('ja:sound', 'off');
		});
		await page.goto('/skills');
		await waitForApplicationGate(page);
		await expect(gateSoundToggle(page)).toHaveAttribute('aria-pressed', 'false');
		await skipButton(page).click();
		await expectPageRevealed(page);
		await page.locator('main h1').click();
		expect(await audioStates(page)).toEqual([]);
	});
});
