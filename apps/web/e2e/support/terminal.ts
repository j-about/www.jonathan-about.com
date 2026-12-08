/**
 * Locators and helpers for the terminal of the website.
 */

import { expect, type Locator, type Page } from '@playwright/test';
import { SEED } from './seed.ts';

export const PROMPT = 'jonathan@about:~$';

/** Paths of every content page of the seed, project pages included. */
export const CONTENT_PATHS: readonly string[] = [
	...SEED.pages.map((entry) => entry.route),
	...SEED.projects.map((project) => `/projects/${project.slug}`),
];

/** The prompt line of the page, above its output. */
export function pagePrompt(page: Page): Locator {
	return page.locator('main > .prompt');
}

export function output(page: Page): Locator {
	return page.locator('main > .output');
}

/** The live region that announces page and screen changes. */
export function announcer(page: Page): Locator {
	return page.locator('[data-announcer]');
}

export function commandInput(page: Page): Locator {
	return page.getByRole('textbox', { name: SEED.labels.commandPlaceholder });
}

export function statusBar(page: Page): Locator {
	return page.getByRole('contentinfo');
}

export function pagerPosition(page: Page): Locator {
	return page.locator('[data-pager-position]');
}

/** Waits until the application has hydrated and split the output into screens. */
export async function waitForTerminal(page: Page): Promise<void> {
	await expect(page.locator('.terminal')).toHaveAttribute('data-screens', /^(fit|scroll)$/);
}

/** Types `command` in the command line and runs it. */
export async function runCommand(page: Page, command: string): Promise<void> {
	const input = commandInput(page);
	await input.fill(command);
	await input.press('Enter');
}
