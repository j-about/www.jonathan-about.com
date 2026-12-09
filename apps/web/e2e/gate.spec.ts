import type { Page } from '@playwright/test';
import { expect, INTRO_SEEN_COOKIE, test } from './support/fixtures.ts';
import {
	connectButton,
	expectIntroPlaying,
	expectPageRevealed,
	gate,
	gateSoundToggle,
	skipButton,
} from './support/intro.ts';
import { SEED } from './support/seed.ts';
import { stackEnvironment } from './support/stack.ts';
import { PROMPT, pagePrompt, statusBar, waitForTerminal } from './support/terminal.ts';

const { webUrl: baseURL } = stackEnvironment();

declare global {
	interface Window {
		/** Animation frames the page has run, one per rendering update. */
		renderedFrames?: number;
	}
}

test.use({ introSeen: false });

/** Font files of the website, by face. */
const FACES =
	/\/assets\/(terminal-courier-prime|rain-biz-udgothic|trace-kosugi-maru)-400-[^/]+\.woff2$/;

/** Font files of the faces only the intro draws with. */
const INTRO_FACES = /\/assets\/(rain-biz-udgothic|trace-kosugi-maru)-400-[^/]+\.woff2$/;

/** Faces of the font preloads of an HTML document, in order. */
function fontPreloadsOf(html: string): string[] {
	return [...html.matchAll(/<link [^>]*rel="preload"[^>]*>/g)]
		.map((match) => /href="([^"]+)"/.exec(match[0])?.[1] ?? '')
		.map((href) => FACES.exec(href)?.[1] ?? href);
}

/** Families of the faces only the intro draws with (`@jonathan-about/fonts`). */
const INTRO_FAMILIES: readonly string[] = ['BIZ UDGothic', 'Kosugi Maru'];

/** Status of each face of the intro in the page's font set, by family. */
function introFaceStatuses(page: Page): Promise<Record<string, FontFaceLoadStatus>> {
	return page.evaluate(
		(families) =>
			Object.fromEntries(
				Array.from(document.fonts)
					.map((face) => [face.family.replace(/["']/g, ''), face.status] as const)
					.filter(([family]) => families.includes(family)),
			),
		INTRO_FAMILIES,
	);
}

/** The same status for each face of the intro. */
function introFacesAll(status: FontFaceLoadStatus): Record<string, FontFaceLoadStatus> {
	return Object.fromEntries(INTRO_FAMILIES.map((family) => [family, status]));
}

/** Faces whose files the page requests, in order, from now on. */
function recordFaceRequests(page: Page): string[] {
	const requested: string[] = [];
	page.on('request', (request) => {
		const face = FACES.exec(new URL(request.url()).pathname)?.[1];
		if (face !== undefined) {
			requested.push(face);
		}
	});
	return requested;
}

/** Waits for the load event and then for the browser to be idle, as the intro's prefetch does. */
async function afterIdle(page: Page): Promise<void> {
	await page.waitForLoadState('load');
	await page.evaluate(
		() =>
			new Promise<void>((resolve) => {
				if (typeof window.requestIdleCallback === 'function') {
					window.requestIdleCallback(() => resolve());
				} else {
					window.setTimeout(resolve, 0);
				}
			}),
	);
}

/** Expects the gate to be gone, the terminal shown and the intro marked as seen. */
async function expectTerminalShown(page: Page): Promise<void> {
	await expect(page.locator('html')).not.toHaveAttribute('data-gate');
	await expect(gate(page)).toHaveCount(0);
	await expect(page.getByRole('main')).toBeVisible();
	const cookies = await page.context().cookies();
	const marker = cookies.find((cookie) => cookie.name === INTRO_SEEN_COOKIE.name);
	expect(marker?.value).toBe(INTRO_SEEN_COOKIE.value);
	expect(marker?.expires, 'a session cookie').toBe(-1);
}

test.describe('gate', () => {
	test('a first visit shows the gate over the page, connect focused', async ({ page }) => {
		await page.goto('/skills');
		await waitForTerminal(page);
		await expect(page.locator('html')).toHaveAttribute('data-gate', '');
		await expect(connectButton(page)).toBeFocused();
		await expect(skipButton(page)).toBeVisible();
		await expect(gateSoundToggle(page)).toHaveAttribute('aria-pressed', 'true');
		await expect(page.locator('.terminal')).toBeHidden();
		await expect(pagePrompt(page)).toHaveText(`${PROMPT} cd skills`);
	});

	test('the gate loads the faces of the intro once it is shown, and the intro uses them', async ({
		page,
	}) => {
		const requested = recordFaceRequests(page);
		const response = await page.goto('/');
		expect(fontPreloadsOf((await response?.text()) ?? '')).toEqual(['terminal-courier-prime']);
		await waitForTerminal(page);
		await expect.poll(() => introFaceStatuses(page)).toEqual(introFacesAll('loaded'));
		await connectButton(page).click();
		await expectIntroPlaying(page);
		await page.keyboard.press('Escape');
		await expectPageRevealed(page);
		expect(requested).toContain('terminal-courier-prime');
		expect(requested.filter((face) => face !== 'terminal-courier-prime').sort()).toEqual([
			'rain-biz-udgothic',
			'trace-kosugi-maru',
		]);
	});

	test('a page shown without the gate loads the terminal face only', async ({ page, context }) => {
		await context.addCookies([{ ...INTRO_SEEN_COOKIE, url: baseURL }]);
		const requested = recordFaceRequests(page);
		const response = await page.goto('/skills');
		expect(fontPreloadsOf((await response?.text()) ?? '')).toEqual(['terminal-courier-prime']);
		await waitForTerminal(page);
		await afterIdle(page);
		expect(await introFaceStatuses(page)).toEqual(introFacesAll('unloaded'));
		expect([...new Set(requested)]).toEqual(['terminal-courier-prime']);
	});

	test('the gate renders while the faces of the intro are on their way', async ({ page }) => {
		const { promise: facesHeld, resolve: releaseFaces } = Promise.withResolvers<void>();
		await page.route(INTRO_FACES, async (route) => {
			await facesHeld;
			await route.continue();
		});
		await page.addInitScript(() => {
			window.renderedFrames = 0;
			const count = (): void => {
				window.renderedFrames = (window.renderedFrames ?? 0) + 1;
				window.requestAnimationFrame(count);
			};
			window.requestAnimationFrame(count);
		});
		const renderedFrames = (): Promise<number> => page.evaluate(() => window.renderedFrames ?? 0);
		await page.goto('/', { waitUntil: 'commit' });
		await expect(connectButton(page)).toBeVisible();
		await expect.poll(renderedFrames).toBeGreaterThan(0);
		await waitForTerminal(page);
		await expect.poll(() => introFaceStatuses(page)).toEqual(introFacesAll('loading'));
		const framesWithFacesPending = await renderedFrames();
		await expect.poll(renderedFrames).toBeGreaterThan(framesWithFacesPending);
		releaseFaces();
		await expect.poll(() => introFaceStatuses(page)).toEqual(introFacesAll('loaded'));
	});

	test('the gate shows before the application runs and keeps an early key', async ({ page }) => {
		const { promise: scriptsHeld, resolve: releaseScripts } = Promise.withResolvers<void>();
		await page.route(/\/assets\/entry\.client-[^/]+\.js$/, async (route) => {
			await scriptsHeld;
			await route.continue();
		});
		await page.goto('/', { waitUntil: 'commit' });
		await expect(skipButton(page)).toBeVisible();
		await expect(connectButton(page)).toBeVisible();
		await expect(page.locator('.terminal')).toBeHidden();
		await page.keyboard.press('Escape');
		expect(await page.evaluate(() => window.jaGate?.actions ?? [])).toEqual(['skip']);
		releaseScripts();
		await expectTerminalShown(page);
	});

	test('Enter connects and plays the intro, which Escape ends', async ({ page }) => {
		await page.goto('/');
		await waitForTerminal(page);
		await page.keyboard.press('Enter');
		await expectIntroPlaying(page);
		await page.keyboard.press('Escape');
		await expectTerminalShown(page);
		await expectPageRevealed(page);
	});

	test('Escape skips the gate', async ({ page }) => {
		await page.goto('/education');
		await waitForTerminal(page);
		await page.keyboard.press('Escape');
		await expectTerminalShown(page);
		await expect(page).toHaveURL('/education');
	});

	test('the controls are reachable with Tab and work with the keyboard', async ({ page }) => {
		await page.goto('/');
		await waitForTerminal(page);
		await expect(connectButton(page)).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(skipButton(page)).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(gateSoundToggle(page)).toBeFocused();
		await page.keyboard.press('Space');
		await expect(gateSoundToggle(page)).toHaveAttribute('aria-pressed', 'false');
		await page.keyboard.press('Shift+Tab');
		await expect(skipButton(page)).toBeFocused();
		await page.keyboard.press('Enter');
		await expectTerminalShown(page);
	});

	test('the sound choice made on the gate is kept', async ({ page }) => {
		await page.goto('/');
		await waitForTerminal(page);
		await gateSoundToggle(page).click();
		await expect(gateSoundToggle(page)).toHaveAttribute('aria-pressed', 'false');
		expect(await page.evaluate(() => localStorage.getItem('ja:sound'))).toBe('off');
		await skipButton(page).click();
		await expectTerminalShown(page);
		await expect(statusBar(page).getByRole('button', { name: SEED.labels.sound })).toHaveAttribute(
			'aria-pressed',
			'false',
		);
	});

	test('the gate shows once per browser session', async ({ page, browser }) => {
		await page.goto('/');
		await waitForTerminal(page);
		await skipButton(page).click();
		await expectTerminalShown(page);

		await page.reload();
		await waitForTerminal(page);
		await expect(page.locator('html')).not.toHaveAttribute('data-gate');
		await expect(gate(page)).toHaveCount(0);
		await page.goto('/contact');
		await expect(page.getByRole('main')).toBeVisible();
		await expect(gate(page)).toHaveCount(0);

		const nextSession = await browser.newContext({ baseURL });
		try {
			const nextPage = await nextSession.newPage();
			await nextPage.goto('/contact');
			await expect(gate(nextPage)).toBeVisible();
		} finally {
			await nextSession.close();
		}
	});

	test('with reduced motion the cursor does not blink', async ({ page }) => {
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.goto('/');
		await waitForTerminal(page);
		const animation = await page
			.locator('.gate-cursor')
			.evaluate((cursor) => getComputedStyle(cursor).animationName);
		expect(animation).toBe('none');
	});
});

test.describe('pages without the gate', () => {
	test('crawlers get the page', async ({ browser }) => {
		const context = await browser.newContext({
			baseURL,
			userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
		});
		try {
			const page = await context.newPage();
			const response = await page.goto('/skills');
			expect(await response?.text()).not.toContain('jaGate');
			await expect(page.locator('html')).not.toHaveAttribute('data-gate');
			await expect(gate(page)).toHaveCount(0);
			await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
		} finally {
			await context.close();
		}
	});

	test('without JavaScript the page shows as it is', async ({ browser }) => {
		const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
		try {
			const page = await context.newPage();
			await page.goto('/skills');
			await expect(page.locator('html')).not.toHaveAttribute('data-gate');
			await expect(gate(page)).toBeHidden();
			await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
			await expect(pagePrompt(page)).toHaveText(`${PROMPT} cd skills`);
		} finally {
			await context.close();
		}
	});
});
