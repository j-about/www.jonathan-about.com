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

/**
 * Clicks a button of the gate before the application runs. WebKit holds the
 * rendering of a page as sparse as the gate until the resources that hold its
 * load event have loaded, so the click cannot wait for animation frames to
 * find the button stable: it waits for the button to be visible, then clicks
 * its centre.
 */
export async function clickEarly(button: Locator): Promise<void> {
	await expect(button).toBeVisible();
	await button.click({ force: true });
}

/** Clicks the gate away from its buttons, which does nothing but count as an interaction. */
export async function clickGateBackground(page: Page): Promise<void> {
	await expect(gate(page)).toBeVisible();
	await gate(page).click({ position: { x: 2, y: 2 }, force: true });
}

/** Waits until the application has taken the gate over from the inline script. */
export async function waitForApplicationGate(page: Page): Promise<void> {
	await expect.poll(() => page.evaluate(() => window.jaGate?.ready ?? false)).toBe(true);
}

/** The element the intro engine renders into. */
export function introStage(page: Page): Locator {
	return page.locator('.gate-stage');
}

/** What the engine renders: the canvas of the animated version, or the block of the still version. */
export function introLayer(page: Page): Locator {
	return introStage(page).locator(':scope > canvas, :scope > div');
}

/** Where a letter of the still version's name is drawn, in CSS pixels from the top left of the viewport. */
export interface LetterBox {
	readonly letter: string;
	readonly left: number;
	readonly right: number;
	readonly top: number;
	readonly bottom: number;
}

/**
 * Waits for the still version, then reads the letters of its name (the first
 * block of its layer) and where each is drawn, in the order of the text.
 */
export function stillNameLetters(page: Page): Promise<readonly LetterBox[]> {
	return introStage(page)
		.locator(':scope > div > div')
		.first()
		.evaluate((name) => {
			const letters: LetterBox[] = [];
			const walker = document.createTreeWalker(name, NodeFilter.SHOW_TEXT);
			for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
				const text = node.textContent ?? '';
				for (let index = 0; index < text.length; index += 1) {
					const letter = text.charAt(index);
					if (letter.trim() === '') {
						continue;
					}
					const range = document.createRange();
					range.setStart(node, index);
					range.setEnd(node, index + 1);
					const box = range.getBoundingClientRect();
					letters.push({
						letter,
						left: box.left,
						right: box.right,
						top: box.top,
						bottom: box.bottom,
					});
				}
			}
			return letters;
		});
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
