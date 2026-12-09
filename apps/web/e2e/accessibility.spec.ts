import { expectNoAxeViolations } from './support/axe.ts';
import { expect, test } from './support/fixtures.ts';
import { connectButton, expectIntroPlaying } from './support/intro.ts';
import { SEED } from './support/seed.ts';
import { CONTENT_PATHS, runCommand, waitForTerminal } from './support/terminal.ts';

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
