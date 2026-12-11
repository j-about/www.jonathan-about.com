/**
 * A client entry that cannot start, for the tests of the inline script of
 * `<head>` that lays the page out without the application
 * (`app/lib/start.ts`), with or without the gate (`app/lib/gate.ts`).
 */

import { expect, type Page } from '@playwright/test';

/** The client entry, whose arrival starts the application. */
export const CLIENT_ENTRY = /\/assets\/entry\.client-[^/]+\.js$/;

/** Holds the client entry, so the page shows without the application; returns its release. */
export async function holdClientEntry(page: Page): Promise<() => void> {
	const { promise: held, resolve: release } = Promise.withResolvers<void>();
	await page.route(CLIENT_ENTRY, async (route) => {
		await held;
		await route.continue();
	});
	return release;
}

/** Address of the image that `holdLoad` has the document load. */
const HELD_IMAGE = '/e2e-held-image.gif';

/** A transparent GIF of one pixel. */
const PIXEL = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

/**
 * Holds the window's `load` event: once the document has been parsed, it
 * starts to load an image, as a script of the page can, and the event waits
 * for that image, whose response waits for the release returned.
 */
export async function holdLoad(page: Page): Promise<() => void> {
	const { promise: held, resolve: release } = Promise.withResolvers<void>();
	await page.route(`**${HELD_IMAGE}`, async (route) => {
		await held;
		await route.fulfill({ contentType: 'image/gif', body: PIXEL });
	});
	await page.addInitScript((source) => {
		document.addEventListener('DOMContentLoaded', () => {
			new Image().src = source;
		});
	}, HELD_IMAGE);
	return release;
}

/** Fails the requests for the client entry, as a network error or a content blocker does. */
export async function failClientEntry(
	page: Page,
	held: Promise<void> = Promise.resolve(),
): Promise<void> {
	await page.route(CLIENT_ENTRY, async (route) => {
		await held;
		await route.abort();
	});
}

/** Serves `code` as the client entry, once `held` has settled. */
export async function replaceClientEntry(
	page: Page,
	code: string,
	held: Promise<void> = Promise.resolve(),
): Promise<void> {
	await page.route(CLIENT_ENTRY, async (route) => {
		await held;
		await route.fulfill({ contentType: 'text/javascript', body: code });
	});
}

/** Message of the error thrown by the client entry that fails while it evaluates. */
export const ENTRY_ERROR = 'the client entry failed';

/** A client entry that throws while it evaluates. */
export const THROWING_ENTRY = `throw new Error(${JSON.stringify(ENTRY_ERROR)});`;

/** A client entry that runs and never starts the application. */
export const IDLE_ENTRY = 'export {};';

/** Event on which the client entry that fails imports the real one (`?late`). */
export const LATE_START_EVENT = 'e2e-late-start';

/**
 * A client entry that throws while it evaluates, so the application does not
 * start, then imports the real one, which starts it, on `LATE_START_EVENT`.
 */
export const LATE_ENTRY = `addEventListener(${JSON.stringify(LATE_START_EVENT)}, () => import(\`\${import.meta.url}?late\`), { once: true });
${THROWING_ENTRY}`;

/** Starts the application of a page served `LATE_ENTRY`. */
export async function startLate(page: Page): Promise<void> {
	await page.evaluate((name) => window.dispatchEvent(new Event(name)), LATE_START_EVENT);
}

/** Whether the inline script has found that the application cannot start. */
export function startFailed(page: Page): Promise<boolean> {
	return page.evaluate(() => window.jaStart?.failed ?? false);
}

/**
 * Expects the page laid out as without JavaScript: not split into screens, it
 * scrolls as a document, the output with it.
 */
export async function expectPageScrollsAsDocument(page: Page): Promise<void> {
	await expect(page.locator('.terminal')).toHaveAttribute('data-screens', 'scroll');
	expect(
		await page.locator('[data-output]').evaluate((output) => getComputedStyle(output).overflowY),
	).toBe('visible');
}

/**
 * Serves the document at `path` with `css` in a style element at the end of
 * its `<head>`, as a user style sheet applies: on a page without JavaScript,
 * where no script can add it after load.
 */
export async function serveWithStyle(page: Page, path: string, css: string): Promise<void> {
	await page.route(path, async (route) => {
		const response = await route.fetch();
		const headers = Object.fromEntries(
			Object.entries(response.headers()).filter(
				([name]) => name !== 'content-encoding' && name !== 'content-length',
			),
		);
		const body = (await response.text()).replace('</head>', `<style>${css}</style></head>`);
		await route.fulfill({ response, headers, body });
	});
}
