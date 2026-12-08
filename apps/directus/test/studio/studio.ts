/**
 * Helpers of the Studio browser tests: sign-in, REST calls with the Studio
 * session, screenshots and the facts the tests record.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';

/** Error raised when the Directus API answers something the tests cannot read. */
export class StudioApiError extends Error {
	override readonly name = 'StudioApiError';
}

export function requiredEnv(name: string): string {
	const value = process.env[name];
	if (value === undefined || value === '') {
		throw new Error(`${name} must be set to run the Studio tests.`);
	}
	return value;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The `data` member of a Directus API answer. */
export async function apiData(page: Page, path: string): Promise<unknown> {
	const response = await page.request.get(path);
	if (!response.ok()) {
		throw new StudioApiError(`GET ${path} answered ${response.status()}.`);
	}
	const body: unknown = await response.json();
	if (!isRecord(body) || !('data' in body)) {
		throw new StudioApiError(`GET ${path} answered without data.`);
	}
	return body.data;
}

export async function apiPatch(page: Page, path: string, data: object): Promise<void> {
	const response = await page.request.patch(path, { data });
	if (!response.ok()) {
		throw new StudioApiError(`PATCH ${path} answered ${response.status()}.`);
	}
}

export function recordOf(value: unknown, what: string): Readonly<Record<string, unknown>> {
	if (!isRecord(value)) {
		throw new StudioApiError(`${what} is not an object.`);
	}
	return value;
}

export function stringOf(value: unknown, what: string): string {
	if (typeof value !== 'string') {
		throw new StudioApiError(`${what} is not a string.`);
	}
	return value;
}

/** Hexadecimal SHA-256 of the UTF-8 bytes of `text`. */
export function sha256Hex(text: string): string {
	return createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * Signs in with the administrator account and closes the licence dialog the
 * Studio shows to an administrator until a plan is chosen.
 */
export async function signIn(page: Page): Promise<void> {
	await page.goto('/admin/login');
	await page.locator('input[type="email"]').fill(requiredEnv('ADMIN_EMAIL'));
	await page.locator('input[type="password"]').fill(requiredEnv('ADMIN_PASSWORD'));
	await page.locator('button[type="submit"]').click();
	await page.waitForURL(/\/admin\/(?!login)/);
}

/** Dialogs the Studio opens for an administrator: licence plan, then project owner. */
const MAX_STUDIO_DIALOGS = 3;

/**
 * Closes the licence and project-owner dialogs when the Studio shows them,
 * with their secondary action (skip, remind later).
 */
export async function closeLicenceDialog(page: Page): Promise<void> {
	const skip = page.locator('.v-card-actions .v-button.secondary button').first();
	for (let dialog = 0; dialog < MAX_STUDIO_DIALOGS; dialog += 1) {
		try {
			await skip.waitFor({ state: 'visible', timeout: 3000 });
		} catch {
			return;
		}
		const label = (await skip.textContent())?.trim() ?? '';
		if (label === '') {
			throw new Error('A Studio dialog has a secondary action without a label.');
		}
		await skip.click();
		await expect(
			page.locator('.v-card-actions .v-button.secondary button', { hasText: label }),
		).toHaveCount(0);
	}
}

/** Language of the signed-in user, `null` for the project default. */
export async function userLanguage(page: Page): Promise<string | null> {
	const user = recordOf(await apiData(page, '/users/me?fields=language'), 'The user');
	return typeof user.language === 'string' ? user.language : null;
}

export async function setUserLanguage(page: Page, language: string | null): Promise<void> {
	await apiPatch(page, '/users/me', { language });
}

/** Opens a Studio page and waits for the form of the item. */
export async function openItem(page: Page, path: string): Promise<void> {
	await page.goto(path);
	await closeLicenceDialog(page);
	await expect(page.locator('.v-form').first()).toBeVisible();
}

const screenshotDir = process.env.STUDIO_SCREENSHOT_DIR;

/** Saves a screenshot of the page when STUDIO_SCREENSHOT_DIR is set. */
export async function screenshot(page: Page, name: string): Promise<void> {
	if (screenshotDir === undefined || screenshotDir === '') {
		return;
	}
	mkdirSync(screenshotDir, { recursive: true });
	await page.screenshot({ path: join(screenshotDir, `${name}.png`) });
}

/** Writes facts measured by a test next to the screenshots when STUDIO_SCREENSHOT_DIR is set. */
export function record(name: string, facts: object): void {
	if (screenshotDir === undefined || screenshotDir === '') {
		return;
	}
	mkdirSync(screenshotDir, { recursive: true });
	writeFileSync(join(screenshotDir, `${name}.json`), `${JSON.stringify(facts, null, 2)}\n`);
}

/** Face, size and loading state of the terminal font as the browser uses it on `selector`. */
export interface FontFacts {
	readonly fontFamily: string;
	readonly fontSize: string;
	/** `document.fonts.check` for the size and family of the element. */
	readonly faceAvailable: boolean;
	/** Status of each registered face of the terminal family. */
	readonly faceStatuses: readonly string[];
}

export async function fontFacts(page: Page, selector: string): Promise<FontFacts> {
	return page.locator(selector).evaluate(async (element) => {
		await document.fonts.ready;
		const style = getComputedStyle(element);
		const faceStatuses: string[] = [];
		document.fonts.forEach((face) => {
			if (face.family.replaceAll('"', '') === 'Courier Prime') {
				faceStatuses.push(face.status);
			}
		});
		return {
			fontFamily: style.fontFamily,
			fontSize: style.fontSize,
			faceAvailable: document.fonts.check(`${style.fontSize} "Courier Prime"`),
			faceStatuses,
		};
	});
}

/**
 * Collects the console errors of a page and the requests that failed, to
 * check that none comes from the extensions or the CSP. Each console error
 * keeps the URL it was logged for, and each failed response its status and
 * path.
 */
export function consoleErrors(page: Page): string[] {
	const errors: string[] = [];
	page.on('console', (message) => {
		if (message.type() === 'error') {
			const source = message.location().url;
			errors.push(source === '' ? message.text() : `${message.text()} (${source})`);
		}
	});
	page.on('pageerror', (error) => {
		errors.push(error.message);
	});
	page.on('response', (response) => {
		if (response.status() >= 400) {
			const url = new URL(response.url());
			errors.push(
				`${response.request().method()} ${url.pathname}${url.search} answered ${response.status()}`,
			);
		}
	});
	return errors;
}
