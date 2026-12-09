import type { Locator, Page } from '@playwright/test';
import { expectNoAxeViolations } from './support/axe.ts';
import { expect, test } from './support/fixtures.ts';
import { connectButton, expectIntroPlaying } from './support/intro.ts';
import { SEED } from './support/seed.ts';
import { CONTENT_PATHS, runCommand, statusBar, waitForTerminal } from './support/terminal.ts';

/** Text on black, and black on text: the colours of a focused or hovered control. */
const TEXT = 'rgb(121, 253, 173)';
const BLACK = 'rgb(0, 0, 0)';

/** Presses Tab until `target` has focus. */
async function tabTo(page: Page, target: Locator): Promise<void> {
	for (let step = 0; step < 60; step += 1) {
		await page.keyboard.press('Tab');
		if (await target.evaluate((element) => element === document.activeElement)) {
			return;
		}
	}
	throw new Error('Tab never reached the control');
}

async function colours(control: Locator): Promise<readonly string[]> {
	return control.evaluate((element) => {
		const style = getComputedStyle(element);
		return [style.color, style.backgroundColor];
	});
}

test.describe('accessibility', () => {
	for (const path of [...CONTENT_PATHS, '/nope']) {
		test(`${path} has no axe violations`, async ({ page }) => {
			await page.goto(path);
			await waitForTerminal(page);
			await expectNoAxeViolations(page, path);
		});
	}

	test('the second screen and the command transcript have no axe violations', async ({ page }) => {
		await page.setViewportSize({ width: 320, height: 568 });
		await page.goto('/skills?page=2');
		await waitForTerminal(page);
		await expectNoAxeViolations(page, '/skills?page=2');
		await runCommand(page, 'hepl');
		await runCommand(page, 'help');
		await expectNoAxeViolations(page, 'the transcript of hepl and help');
	});

	test('a focused link or button of the log is black on the text colour, with the outline', async ({
		page,
	}) => {
		await page.goto('/projects');
		await waitForTerminal(page);
		const project = page.locator('.entries a').first();
		await tabTo(page, project);
		expect(await project.evaluate((element) => element.matches(':focus-visible'))).toBe(true);
		expect(await colours(project)).toEqual([BLACK, TEXT]);
		expect(await project.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe(
			'solid',
		);

		await runCommand(page, 'hepl');
		const help = page.getByRole('log').getByRole('button', { name: 'help', exact: true });
		await page.locator('.skip-link').focus();
		await tabTo(page, help);
		expect(await colours(help)).toEqual([BLACK, TEXT]);
	});

	test('disabled buttons are struck through, not only dimmed', async ({ page }) => {
		await page.goto('/projects');
		await waitForTerminal(page);
		const previous = statusBar(page).getByRole('button', { name: SEED.labels.previous });
		await expect(previous).toHaveAttribute('aria-disabled', 'true');
		const decoration = (control: Locator): Promise<string> =>
			control.evaluate((element) => getComputedStyle(element).textDecorationLine);
		expect(await decoration(previous)).toBe('line-through');
		const sound = statusBar(page).getByRole('button', { name: SEED.labels.sound });
		expect(await decoration(sound)).toBe('none');
	});

	test.describe('gate', () => {
		test.use({ introSeen: false });

		test('the gate has no axe violations', async ({ page }) => {
			await page.goto('/');
			await waitForTerminal(page);
			await expect(page.getByRole('region', { name: SEED.siteName })).toBeVisible();
			await expectNoAxeViolations(page, 'the gate');
		});

		test('the intro has no axe violations', async ({ page }) => {
			await page.goto('/');
			await waitForTerminal(page);
			await connectButton(page).click();
			await expectIntroPlaying(page);
			await expectNoAxeViolations(page, 'the intro');
		});
	});
});
