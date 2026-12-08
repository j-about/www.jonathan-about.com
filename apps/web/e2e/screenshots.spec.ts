import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures.ts';
import { SEED } from './support/seed.ts';
import {
	CONTENT_PATHS,
	pagerPosition,
	runCommand,
	statusBar,
	waitForTerminal,
} from './support/terminal.ts';

/**
 * Screenshots of every page for review, at scale 1: the pages and the gate on
 * a desktop (1280x800) and a phone (390x844), and each screen of every page
 * at 320x568. They are written to E2E_SCREENSHOT_DIR, by default
 * `test-results/screenshots`.
 */

const DIRECTORY =
	process.env.E2E_SCREENSHOT_DIR ??
	fileURLToPath(new URL('../test-results/screenshots/', import.meta.url));

const PATHS = [...CONTENT_PATHS, '/nope'];

const SIZES = [
	{ name: 'desktop', viewport: { width: 1280, height: 800 } },
	{ name: 'mobile', viewport: { width: 390, height: 844 } },
] as const;

function fileName(path: string): string {
	return path === '/' ? 'home' : path.slice(1).replaceAll('/', '-');
}

async function capture(page: Page, name: string): Promise<void> {
	mkdirSync(DIRECTORY, { recursive: true });
	await page.evaluate(async () => {
		await document.fonts.ready;
	});
	await page.screenshot({
		path: join(DIRECTORY, `${name}.png`),
		animations: 'disabled',
		fullPage: true,
	});
}

test.use({ deviceScaleFactor: 1 });

for (const size of SIZES) {
	test.describe(`screenshots at ${size.name}`, () => {
		test.use({ viewport: size.viewport });

		test('pages', async ({ page }) => {
			for (const path of PATHS) {
				await page.goto(path);
				await waitForTerminal(page);
				await capture(page, `${fileName(path)}-${size.name}`);
			}
		});

		test('command transcript', async ({ page }) => {
			await page.goto('/');
			await waitForTerminal(page);
			await runCommand(page, 'hepl');
			await runCommand(page, 'help');
			await capture(page, `command-help-${size.name}`);
		});

		test.describe('gate', () => {
			test.use({ introSeen: false });

			test('gate', async ({ page }) => {
				await page.goto('/');
				await waitForTerminal(page);
				await expect(page.getByRole('region', { name: SEED.siteName })).toBeVisible();
				await capture(page, `gate-${size.name}`);
			});
		});
	});
}

test.describe('screenshots of screens at 320x568', () => {
	test.use({ viewport: { width: 320, height: 568 } });

	test('every screen of every page', async ({ page }) => {
		const next = statusBar(page).getByRole('button', { name: SEED.labels.next });
		for (const path of PATHS) {
			await page.goto(path);
			await waitForTerminal(page);
			const count = Number((await pagerPosition(page).textContent())?.split('/')[1] ?? '1');
			for (let screen = 1; screen <= count; screen += 1) {
				if (screen > 1) {
					await next.click();
					await expect(pagerPosition(page)).toHaveText(`${screen}/${count}`);
				}
				await capture(page, `${fileName(path)}-narrow-${screen}`);
			}
		}
	});
});
