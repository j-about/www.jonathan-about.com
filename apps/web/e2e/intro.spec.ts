import { SMALLEST_VIEWPORT } from '@jonathan-about/shared/terminal';
import type { Page } from '@playwright/test';
import { audioStates, recordAudioContexts, setHidden } from './support/audio.ts';
import { expect, test } from './support/fixtures.ts';
import {
	connectButton,
	cspViolations,
	expectIntroPlaying,
	expectPageRevealed,
	INTRO_CHUNK,
	introLayer,
	introStage,
	recordCspViolations,
	recordIntroChunkRequests,
	skipButton,
	stillNameLetters,
} from './support/intro.ts';
import { SEED } from './support/seed.ts';
import {
	announcer,
	commandInput,
	expectPageShown,
	PROMPT,
	pagePrompt,
	runCommand,
	statusBar,
	TEXT_SPACING_CSS,
	waitForTerminal,
} from './support/terminal.ts';

declare global {
	interface Window {
		/** Animation frames the page has requested. */
		frameRequests?: number;
		/** WebGL contexts the page has created. */
		webGlContexts?: (WebGLRenderingContext | WebGL2RenderingContext)[];
		/** Canvases the page has asked a context of. */
		contextCanvases?: Set<HTMLCanvasElement>;
		/** Texts the announcer has read since `recordAnnouncements`. */
		announcements?: string[];
	}
}

/** Family of the rain face (`@jonathan-about/fonts`), which only the intro draws with. */
const RAIN_FAMILY = 'BIZ UDGothic';

/** Whether the rain face of the page's font set is loaded; only the intro draws with it. */
function rainFaceLoaded(page: Page): Promise<boolean> {
	return page.evaluate(
		(family) =>
			Array.from(document.fonts).some(
				(face) => face.family.replace(/["']/g, '') === family && face.status === 'loaded',
			),
		RAIN_FAMILY,
	);
}

/** Waits until the rain face is loaded: the engine prepares its glyphs once its faces are. */
async function waitForIntroFaces(page: Page): Promise<void> {
	await expect.poll(() => rainFaceLoaded(page)).toBe(true);
}

/** The rain face's file, which only the intro draws with. */
const RAIN_FONT = /\/assets\/rain-biz-udgothic-400-[^/]+\.woff2$/;

/** Makes every canvas of the page refuse WebGL, as in a browser without it. */
async function disableWebGl(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const getContext = HTMLCanvasElement.prototype.getContext;
		Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
			configurable: true,
			writable: true,
			value(this: HTMLCanvasElement, type: string, options?: unknown) {
				if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') {
					return null;
				}
				return getContext.call(this, type, options);
			},
		});
	});
}

/** Counts the animation frames the page requests, in `window.frameRequests`. */
async function countFrameRequests(page: Page): Promise<void> {
	await page.addInitScript(() => {
		window.frameRequests = 0;
		const request = window.requestAnimationFrame.bind(window);
		window.requestAnimationFrame = (callback) => {
			window.frameRequests = (window.frameRequests ?? 0) + 1;
			return request(callback);
		};
	});
}

/** Records the WebGL contexts the page creates, in `window.webGlContexts`. */
async function recordWebGlContexts(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const contexts: (WebGLRenderingContext | WebGL2RenderingContext)[] = [];
		window.webGlContexts = contexts;
		const getContext = HTMLCanvasElement.prototype.getContext;
		Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
			configurable: true,
			writable: true,
			value(this: HTMLCanvasElement, type: string, options?: unknown) {
				const context: unknown = getContext.call(this, type, options);
				if (
					(context instanceof WebGLRenderingContext || context instanceof WebGL2RenderingContext) &&
					!contexts.includes(context)
				) {
					contexts.push(context);
				}
				return context;
			},
		});
	});
}

/** Records the canvases the page asks a context of, in `window.contextCanvases`. */
async function recordContextCanvases(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const canvases = new Set<HTMLCanvasElement>();
		window.contextCanvases = canvases;
		const getContext = HTMLCanvasElement.prototype.getContext;
		Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
			configurable: true,
			writable: true,
			value(this: HTMLCanvasElement, type: string, options?: unknown) {
				canvases.add(this);
				return getContext.call(this, type, options);
			},
		});
	});
}

/**
 * For each canvas with a context that an engine has placed in an element,
 * whether that element is in the document. The engine draws in one such
 * canvas, in the stage; the canvases it rasterises glyphs in have no parent.
 */
async function placedCanvases(page: Page): Promise<boolean[]> {
	return page.evaluate(() =>
		Array.from(window.contextCanvases ?? [])
			.filter((canvas) => canvas.parentElement !== null)
			.map((canvas) => canvas.isConnected),
	);
}

/** Records the non-empty texts the announcer reads from now on, in `window.announcements`. */
async function recordAnnouncements(page: Page): Promise<void> {
	await announcer(page).evaluate((element) => {
		const texts: string[] = [];
		window.announcements = texts;
		new MutationObserver(() => {
			const text = element.textContent ?? '';
			if (text !== '') {
				texts.push(text);
			}
		}).observe(element, { childList: true, characterData: true, subtree: true });
	});
}

async function announcements(page: Page): Promise<readonly string[]> {
	return page.evaluate(() => window.announcements ?? []);
}

/** Waits until the page has rendered two more frames. */
async function nextFrames(page: Page): Promise<void> {
	await page.evaluate(
		() =>
			new Promise<void>((resolve) => {
				requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
			}),
	);
}

/** Records the initial network priority of each request for an intro chunk (Chromium only). */
async function recordIntroChunkPriorities(page: Page): Promise<readonly string[]> {
	const priorities: string[] = [];
	const session = await page.context().newCDPSession(page);
	session.on('Network.requestWillBeSent', (event) => {
		if (INTRO_CHUNK.test(new URL(event.request.url).pathname)) {
			priorities.push(event.request.initialPriority);
		}
	});
	await session.send('Network.enable');
	return priorities;
}

/** WebGL contexts of the page that are not lost: each holds one of the browser's few slots. */
async function liveWebGlContexts(page: Page): Promise<number> {
	return page.evaluate(
		() => (window.webGlContexts ?? []).filter((context) => !context.isContextLost()).length,
	);
}

/** The canvas WebGLRenderer of three.js draws in: it carries `data-engine`. */
function webGlCanvas(page: Page) {
	return introStage(page).locator(':scope > canvas[data-engine]');
}

test.describe('intro', () => {
	test.use({ introSeen: false });

	test('connect plays the intro under Skip, which ends it on the same page', async ({
		page,
		browserName,
	}) => {
		await recordCspViolations(page);
		await page.goto('/skills');
		await waitForTerminal(page);
		await connectButton(page).click();
		await expectIntroPlaying(page);
		if (browserName === 'chromium') {
			await expect(webGlCanvas(page)).toHaveCount(1);
		}
		await expect(introStage(page)).toHaveAttribute('aria-hidden', 'true');
		await expect(introLayer(page)).toHaveAttribute('aria-hidden', 'true');
		await waitForIntroFaces(page);

		const skip = skipButton(page);
		const box = await skip.boundingBox();
		const coarse = await page.evaluate(() => window.matchMedia('(pointer: coarse)').matches);
		const minimum = coarse ? 44 : 24;
		expect(box?.width ?? 0).toBeGreaterThanOrEqual(minimum);
		expect(box?.height ?? 0).toBeGreaterThanOrEqual(minimum);
		const onTop = await skip.evaluate((button) => {
			const { x, y, width, height } = button.getBoundingClientRect();
			return document.elementFromPoint(x + width / 2, y + height / 2)?.closest('button') === button;
		});
		expect(onTop, 'Skip intro is above the intro').toBe(true);

		await skip.click();
		await expectPageRevealed(page);
		await expect(page).toHaveURL('/skills');
		await expect(introLayer(page)).toHaveCount(0);
		expect(await cspViolations(page)).toEqual([]);
	});

	test('Escape ends the intro while its faces are still loading', async ({ page }) => {
		const { promise: fontHeld, resolve: releaseFont } = Promise.withResolvers<void>();
		await page.route(RAIN_FONT, async (route) => {
			await fontHeld;
			await route.continue();
		});
		await page.goto('/');
		await waitForTerminal(page);
		await page.keyboard.press('Enter');
		await expectIntroPlaying(page);
		expect(await rainFaceLoaded(page)).toBe(false);
		await page.keyboard.press('Escape');
		await expectPageRevealed(page);
		releaseFont();
	});

	test('holding Enter connects once: its repeats do not press Skip intro', async ({ page }) => {
		await page.goto('/');
		await waitForTerminal(page);
		await page.keyboard.down('Enter');
		await expect(skipButton(page)).toBeFocused();
		await page.keyboard.down('Enter');
		await page.keyboard.down('Enter');
		await page.keyboard.up('Enter');
		await expectIntroPlaying(page);
		await page.keyboard.press('Escape');
		await expectPageRevealed(page);
	});

	test('a skip before the engine has arrived ends the intro, which never starts', async ({
		page,
	}) => {
		await recordContextCanvases(page);
		const { promise: engineHeld, resolve: releaseEngine } = Promise.withResolvers<void>();
		await page.route(INTRO_CHUNK, async (route) => {
			await engineHeld;
			await route.continue();
		});
		await page.goto('/');
		await waitForTerminal(page);
		await connectButton(page).click();
		await expect(skipButton(page)).toBeFocused();
		await expect(introLayer(page)).toHaveCount(0);
		await skipButton(page).click();
		await expectPageRevealed(page);
		releaseEngine();
		// A replay that plays has the engine: by then the skipped session would have started it too.
		await statusBar(page).getByRole('button', { name: SEED.labels.replay }).click();
		await expectIntroPlaying(page);
		expect(await placedCanvases(page), 'only the replay draws, in the document').toEqual([true]);
		await page.keyboard.press('Escape');
		await expectPageRevealed(page);
	});

	test('the gate loads the engine and three.js once it is interactive, at low priority', async ({
		page,
		browserName,
	}) => {
		const priorities = browserName === 'chromium' ? await recordIntroChunkPriorities(page) : null;
		const requests = recordIntroChunkRequests(page);
		const response = await page.goto('/');
		const html = (await response?.text()) ?? '';
		expect(html).not.toMatch(/<(link|script)[^>]+\/assets\/(intro|three)-/);
		await waitForTerminal(page);
		const paths = () => [...new Set(requests.map((request) => new URL(request.url()).pathname))];
		await expect.poll(() => paths().length).toBe(2);
		expect(
			paths()
				.map((path) => path.split('-')[0])
				.sort(),
		).toEqual(['/assets/intro', '/assets/three']);
		const preloads = await page.locator('link[rel="modulepreload"]').evaluateAll((links) =>
			links.map((link) => ({
				path: new URL(link.getAttribute('href') ?? '', document.baseURI).pathname,
				priority: link.getAttribute('fetchpriority'),
			})),
		);
		expect(
			preloads
				.filter(({ path }) => INTRO_CHUNK.test(path))
				.sort((a, b) => a.path.localeCompare(b.path)),
			'one low-priority module preload per chunk',
		).toEqual(
			paths()
				.sort()
				.map((path) => ({ path, priority: 'low' })),
		);
		if (priorities !== null) {
			expect(priorities, 'one request per chunk, at low priority').toEqual(['Low', 'Low']);
		}
	});

	test('with reduced motion the still version plays and reveals the page', async ({ page }) => {
		const complete = test.info().project.name === 'chromium';
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.goto('/contact');
		await waitForTerminal(page);
		await page.keyboard.press('Enter');
		await expectIntroPlaying(page);
		await expect(introStage(page).locator(':scope > div')).toHaveCount(1);
		await expect(introStage(page).locator('canvas')).toHaveCount(0);
		if (complete) {
			// The still version lasts 3 seconds; the page shows when it ends.
			await expectPageRevealed(page);
		} else {
			await page.keyboard.press('Escape');
			await expectPageRevealed(page);
		}
		await expect(page).toHaveURL('/contact');
	});

	test.describe('still version on the smallest screen', () => {
		test.use({ viewport: SMALLEST_VIEWPORT });

		for (const spacing of [false, true]) {
			const label = spacing ? 'with text spacing' : 'at the spacing of the face';
			test(`shows every letter of the name on screen ${label}`, async ({ page }) => {
				await page.emulateMedia({ reducedMotion: 'reduce' });
				await page.goto('/');
				await waitForTerminal(page);
				if (spacing) {
					await page.addStyleTag({ content: TEXT_SPACING_CSS });
				}
				await page.keyboard.press('Enter');
				const letters = await stillNameLetters(page);
				await page.keyboard.press('Escape');
				await expectPageRevealed(page);

				expect(letters.map((box) => box.letter).join(''), 'every letter of the name').toBe(
					SEED.fullName.toUpperCase().replaceAll(/\s/gu, ''),
				);
				letters.forEach((box, index) => {
					const where = `letter ${index + 1} (${box.letter})`;
					expect(box.right - box.left, `${where} has a width`).toBeGreaterThan(0);
					expect(box.left, `${where} from the left edge`).toBeGreaterThanOrEqual(0);
					expect(box.right, `${where} to the right edge`).toBeLessThanOrEqual(
						SMALLEST_VIEWPORT.width,
					);
					expect(box.top, `${where} from the top`).toBeGreaterThanOrEqual(0);
					expect(box.bottom, `${where} to the bottom`).toBeLessThanOrEqual(
						SMALLEST_VIEWPORT.height,
					);
					const previous = letters[index - 1];
					if (previous !== undefined) {
						const sameLine = Math.round(box.top) === Math.round(previous.top);
						const after = sameLine ? box.left >= previous.right : box.top >= previous.bottom;
						expect(after, `${where} after the letter before it`).toBe(true);
					}
				});
				if (!spacing) {
					const lines = new Set(letters.map((box) => Math.round(box.top))).size;
					expect(lines, 'the name on one line').toBe(1);
				}
			});
		}
	});

	test('without WebGL the intro draws with Canvas 2D', async ({ page }) => {
		await disableWebGl(page);
		await page.goto('/');
		await waitForTerminal(page);
		await connectButton(page).click();
		await expectIntroPlaying(page);
		await expect(introStage(page).locator(':scope > canvas')).toHaveCount(1);
		await expect(webGlCanvas(page)).toHaveCount(0);
		await waitForIntroFaces(page);
		await skipButton(page).click();
		await expectPageRevealed(page);
	});

	test('while the tab is hidden the intro draws nothing and audio is suspended', async ({
		page,
	}) => {
		await recordAudioContexts(page);
		await countFrameRequests(page);
		await page.goto('/');
		await waitForTerminal(page);
		await connectButton(page).click();
		await expectIntroPlaying(page);
		await expect.poll(() => audioStates(page)).toEqual(['running']);
		await setHidden(page, true);
		await expect.poll(() => audioStates(page)).toEqual(['suspended']);
		const hiddenFrom = await page.evaluate(() => window.frameRequests ?? 0);
		await page.waitForTimeout(500);
		expect(await page.evaluate(() => window.frameRequests ?? 0)).toBe(hiddenFrom);
		await setHidden(page, false);
		await expect.poll(() => audioStates(page)).toEqual(['running']);
		await expect
			.poll(() => page.evaluate(() => window.frameRequests ?? 0))
			.toBeGreaterThan(hiddenFrom);
		await expect(introLayer(page)).toHaveCount(1);
		await page.keyboard.press('Escape');
		await expectPageRevealed(page);
	});
});

test.describe('replay', () => {
	test('pages seen after the gate do not load the engine until replay', async ({ page }) => {
		const requests = recordIntroChunkRequests(page);
		await page.goto('/');
		await waitForTerminal(page);
		await page.waitForTimeout(1_500);
		expect(requests).toHaveLength(0);
		await statusBar(page).getByRole('button', { name: SEED.labels.replay }).click();
		await expectIntroPlaying(page);
		expect(requests.length).toBeGreaterThanOrEqual(2);
		await page.keyboard.press('Escape');
		await expectPageRevealed(page);
	});

	test('the status bar replays the intro over the page after client-side navigation', async ({
		page,
	}) => {
		await recordAudioContexts(page);
		await page.goto('/');
		await waitForTerminal(page);
		const documents: string[] = [];
		page.on('request', (request) => {
			if (request.resourceType() === 'document') {
				documents.push(request.url());
			}
		});
		await page.getByRole('navigation').getByRole('link', { name: 'skills', exact: true }).click();
		await expect(page).toHaveURL('/skills');
		await expect(pagePrompt(page)).toHaveText(`${PROMPT} cd skills`);
		await page.getByRole('navigation').getByRole('link', { name: 'projects', exact: true }).click();
		await expect(page).toHaveURL('/projects');
		await expect(pagePrompt(page)).toHaveText(`${PROMPT} cd projects`);
		const heading = await page.getByRole('heading', { level: 1 }).textContent();
		await expect.poll(() => audioStates(page)).toEqual(['running']);

		await statusBar(page).getByRole('button', { name: SEED.labels.replay }).click();
		await expectIntroPlaying(page);
		await skipButton(page).click();
		await expectPageRevealed(page);
		await expect(page).toHaveURL('/projects');
		await expect(pagePrompt(page)).toHaveText(`${PROMPT} cd projects`);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading ?? '');
		expect(documents, 'no document request').toEqual([]);
		expect(await audioStates(page), 'the same audio context').toEqual(['running']);
	});

	test('the replay command plays the intro again after cd', async ({ page }) => {
		await page.goto('/education');
		await waitForTerminal(page);
		const documents: string[] = [];
		page.on('request', (request) => {
			if (request.resourceType() === 'document') {
				documents.push(request.url());
			}
		});
		await runCommand(page, 'cd skills');
		await expectPageShown(page, '/skills', 'cd skills');
		await runCommand(page, 'replay');
		await expectIntroPlaying(page);
		await page.keyboard.press('Escape');
		await expectPageRevealed(page);
		await expect(page).toHaveURL('/skills');
		await runCommand(page, 'replay');
		await expectIntroPlaying(page);
		await skipButton(page).click();
		await expectPageRevealed(page);
		expect(documents, 'no document request').toEqual([]);
	});

	test('holding Enter on replay plays the intro once: its repeats do not press Skip intro', async ({
		page,
	}) => {
		await page.goto('/skills');
		await waitForTerminal(page);
		await commandInput(page).fill('replay');
		await page.keyboard.down('Enter');
		await expect(skipButton(page)).toBeFocused();
		await page.keyboard.down('Enter');
		await page.keyboard.up('Enter');
		await expectIntroPlaying(page);
		await page.keyboard.press('Escape');
		await expectPageRevealed(page);

		await statusBar(page).getByRole('button', { name: SEED.labels.replay }).focus();
		await page.keyboard.down('Enter');
		await expect(skipButton(page)).toBeFocused();
		await page.keyboard.down('Enter');
		await page.keyboard.up('Enter');
		await expectIntroPlaying(page);
		await page.keyboard.press('Escape');
		await expectPageRevealed(page);
	});

	test('a page opened while the intro plays is announced once, when the intro ends', async ({
		page,
	}) => {
		await page.goto('/');
		await waitForTerminal(page);
		await page.getByRole('navigation').getByRole('link', { name: 'skills', exact: true }).click();
		await expect(pagePrompt(page)).toHaveText(`${PROMPT} cd skills`);
		await expect(announcer(page)).toHaveText(await page.title());
		await recordAnnouncements(page);
		await statusBar(page).getByRole('button', { name: SEED.labels.replay }).click();
		await expectIntroPlaying(page);
		await page.goBack();
		await expect(page).toHaveURL('/');
		await expect(pagePrompt(page)).toHaveText(`${PROMPT} whoami`);
		await nextFrames(page);
		expect(await announcements(page), 'nothing announced under the intro').toEqual([]);
		await expect(skipButton(page)).toBeFocused();
		await page.keyboard.press('Escape');
		await expectPageRevealed(page);
		expect(await announcements(page)).toEqual([await page.title()]);
	});

	test('every play releases its WebGL context when it ends', async ({ page }) => {
		await recordWebGlContexts(page);
		await page.goto('/');
		await waitForTerminal(page);
		const replay = statusBar(page).getByRole('button', { name: SEED.labels.replay });
		for (let play = 1; play <= 3; play += 1) {
			await replay.click();
			await expectIntroPlaying(page);
			await page.keyboard.press('Escape');
			await expectPageRevealed(page);
			expect(await liveWebGlContexts(page), `live WebGL contexts after play ${play}`).toBe(0);
		}
	});
});
