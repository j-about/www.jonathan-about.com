/**
 * Locators and helpers for the gate and the intro.
 */

import { expect, type Locator, type Page, type Request } from '@playwright/test';
import { SEED } from './seed.ts';
import { announcer } from './terminal.ts';

declare global {
	interface Window {
		/** Content-Security-Policy violations reported to the document. */
		cspViolations?: string[];
	}
}

/** The gate and, after connecting, the layer of the intro. */
export function gate(page: Page): Locator {
	return page.getByRole('region', { name: SEED.siteName });
}

export function connectButton(page: Page): Locator {
	return gate(page).getByRole('button', { name: SEED.labels.gateConnect });
}

export function skipButton(page: Page): Locator {
	return gate(page).getByRole('button', { name: SEED.labels.skipIntro });
}

export function gateSoundToggle(page: Page): Locator {
	return gate(page).getByRole('button', { name: SEED.labels.sound });
}

/** The element the intro engine renders into. */
export function introStage(page: Page): Locator {
	return page.locator('.gate-stage');
}

/** What the engine renders: the canvas of the animated version, or the block of the still version. */
export function introLayer(page: Page): Locator {
	return introStage(page).locator(':scope > canvas, :scope > div');
}

/** Script chunks of the intro engine and of three.js, loaded on demand. */
export const INTRO_CHUNK = /\/assets\/(intro|three)-[^/]+\.js$/;

/** Records the requests for the intro chunks made by the page from now on. */
export function recordIntroChunkRequests(page: Page): readonly Request[] {
	const requests: Request[] = [];
	page.on('request', (request) => {
		if (INTRO_CHUNK.test(new URL(request.url()).pathname)) {
			requests.push(request);
		}
	});
	return requests;
}

/** Collects the Content-Security-Policy violations of every document of the page in `window.cspViolations`. */
export async function recordCspViolations(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const violations: string[] = [];
		window.cspViolations = violations;
		document.addEventListener('securitypolicyviolation', (event) => {
			violations.push(`${event.effectiveDirective} ${event.blockedURI}`);
		});
	});
}

export async function cspViolations(page: Page): Promise<readonly string[]> {
	return page.evaluate(() => window.cspViolations ?? []);
}

/** Expects the intro to be playing: its layer in the stage, Skip focused, the page inert under it. */
export async function expectIntroPlaying(page: Page): Promise<void> {
	await expect(introLayer(page)).toHaveCount(1);
	await expect(page.locator('html')).toHaveAttribute('data-gate', '');
	await expect(skipButton(page)).toBeVisible();
	await expect(skipButton(page)).toBeFocused();
	await expect(page.locator('.terminal')).toHaveAttribute('inert', '');
}

/** Expects the gate or the intro to be gone and the page shown, focused on its main area, its title announced. */
export async function expectPageRevealed(page: Page): Promise<void> {
	await expect(page.locator('html')).not.toHaveAttribute('data-gate');
	await expect(gate(page)).toHaveCount(0);
	await expect(page.locator('.terminal')).not.toHaveAttribute('inert');
	await expect(page.getByRole('main')).toBeVisible();
	await expect(page.getByRole('main')).toBeFocused();
	await expect(announcer(page)).toHaveText(await page.title());
}
