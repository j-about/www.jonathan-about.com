import type { CDPSession, Page, Request } from '@playwright/test';
import { START_TIMEOUT_MS } from '../app/lib/start.ts';
import { expect, INTRO_SEEN_COOKIE, test } from './support/fixtures.ts';
import {
	clickEarly,
	clickGateBackground,
	connectButton,
	expectIntroPlaying,
	expectPageRevealed,
	gate,
	gateSoundToggle,
	introLayer,
	recordIntroChunkRequests,
	skipButton,
	waitForApplicationGate,
} from './support/intro.ts';
import { SEED } from './support/seed.ts';
import { stackEnvironment } from './support/stack.ts';
import {
	ENTRY_ERROR,
	expectPageScrollsAsDocument,
	failClientEntry,
	holdClientEntry,
	IDLE_ENTRY,
	LATE_ENTRY,
	replaceClientEntry,
	startLate,
	THROWING_ENTRY,
} from './support/start.ts';
import {
	nextFrames,
	output,
	PROMPT,
	pagePrompt,
	readLayoutWhenParsed,
	statusBar,
	waitForTerminal,
} from './support/terminal.ts';

const { webUrl: baseURL } = stackEnvironment();

declare global {
	interface Window {
		/** Animation frames the page has run, one per rendering update. */
		renderedFrames?: number;
		/** Actions (`data-gate-action`) of the gate's buttons clicked, in order. */
		gateClicks?: string[];
		/** Focus and scroll in the first rendering update that lays the gate out. */
		firstGateFrame?: GateFrame;
		/** Keys whose `keydown` came before that rendering update, in order. */
		keysBeforeFirstGateFrame?: string[];
	}
}

/** Where focus is and how far the page is scrolled in a rendering update. */
interface GateFrame {
	readonly connectFocused: boolean;
	readonly scrollY: number;
}

test.use({ introSeen: false });

/** The stylesheet of the website. */
const STYLESHEET = /\/assets\/[^/]+\.css$/;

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

/** Records the clicks on the gate's buttons in `window.gateClicks`, before any script of the page. */
async function recordGateClicks(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const clicks: string[] = [];
		window.gateClicks = clicks;
		window.addEventListener(
			'click',
			(event) => {
				const button =
					event.target instanceof Element ? event.target.closest('[data-gate-action]') : null;
				if (button !== null) {
					clicks.push(button.getAttribute('data-gate-action') ?? '');
				}
			},
			true,
		);
	});
}

/**
 * Records `window.firstGateFrame` in the first rendering update that lays the
 * connect button out, after its animation frame callbacks: the first
 * notification of a `ResizeObserver` observing the button from the moment the
 * parser inserts it.
 */
async function recordFirstGateFrame(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const observeFirstFrame = (button: Element): void => {
			const sizes = new ResizeObserver(() => {
				sizes.disconnect();
				window.firstGateFrame = {
					connectFocused: document.activeElement === button,
					scrollY: window.scrollY,
				};
			});
			sizes.observe(button);
		};
		const insertions = new MutationObserver(() => {
			const button = document.querySelector('[data-gate-action="connect"]');
			if (button !== null) {
				insertions.disconnect();
				observeFirstFrame(button);
			}
		});
		insertions.observe(document, { childList: true, subtree: true });
	});
}

/**
 * Records in `window.keysBeforeFirstGateFrame` the keys pressed before the
 * first rendering update that lays the connect button out
 * (`recordFirstGateFrame`).
 */
async function recordKeysBeforeFirstGateFrame(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const keys: string[] = [];
		window.keysBeforeFirstGateFrame = keys;
		document.addEventListener(
			'keydown',
			(event) => {
				if (window.firstGateFrame === undefined) {
					keys.push(event.key);
				}
			},
			true,
		);
	});
}

function firstGateFrame(page: Page): Promise<GateFrame | null> {
	return page.evaluate(() => window.firstGateFrame ?? null);
}

/** The first frame of the gate as it must be: connect focused, the page not scrolled. */
const CONNECT_FOCUSED: GateFrame = { connectFocused: true, scrollY: 0 };

function gateClicks(page: Page): Promise<readonly string[]> {
	return page.evaluate(() => window.gateClicks ?? []);
}

/**
 * Focuses the connect button before the application runs. Until then WebKit
 * holds the rendering that applies `autofocus`, so the test focuses it as
 * the attribute does in the other browsers.
 */
async function focusConnectEarly(page: Page): Promise<void> {
	await connectButton(page).focus();
	await expect(connectButton(page)).toBeFocused();
}

/**
 * Expects the intro to play once the events of the key pressed have all been
 * handled: `Skip intro`, which has focus, never pressed.
 */
async function expectConnected(page: Page): Promise<void> {
	await expectIntroPlaying(page);
	await nextFrames(page);
	expect(await gateClicks(page), 'buttons clicked').not.toContain('skip');
	expect(await introLayer(page).count(), 'the intro still plays').toBe(1);
	await expect(skipButton(page)).toBeFocused();
}

/** A key as the DevTools protocol sends it: `keydown`, `keypress` and `keyup` separately. */
interface ProtocolKey {
	readonly key: string;
	readonly code: string;
	readonly windowsVirtualKeyCode: number;
	readonly text: string;
}

const PROTOCOL_ENTER: ProtocolKey = {
	key: 'Enter',
	code: 'Enter',
	windowsVirtualKeyCode: 13,
	text: '\r',
};
const PROTOCOL_SPACE: ProtocolKey = {
	key: ' ',
	code: 'Space',
	windowsVirtualKeyCode: 32,
	text: ' ',
};

/** Sends the `keydown` of `key` alone. */
async function protocolKeyDown(session: CDPSession, key: ProtocolKey): Promise<void> {
	const { text: _, ...event } = key;
	await session.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...event });
}

/** Sends the `keypress` and the `keyup` of `key`. */
async function protocolKeyUp(session: CDPSession, key: ProtocolKey): Promise<void> {
	const { text, ...event } = key;
	await session.send('Input.dispatchKeyEvent', { type: 'char', text, ...event });
	await session.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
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
		const releaseScripts = await holdClientEntry(page);
		await page.goto('/', { waitUntil: 'commit' });
		await expect(skipButton(page)).toBeVisible();
		await expect(connectButton(page)).toBeVisible();
		await expect(page.locator('.terminal')).toBeHidden();
		await page.keyboard.press('Escape');
		expect(await page.evaluate(() => window.jaGate?.actions ?? [])).toEqual(['skip']);
		releaseScripts();
		await expectTerminalShown(page);
	});

	test.describe('a click before the application runs', () => {
		test('on connect plays the intro', async ({ page }) => {
			await recordGateClicks(page);
			const releaseScripts = await holdClientEntry(page);
			await page.goto('/', { waitUntil: 'commit' });
			await clickEarly(connectButton(page));
			expect(await page.evaluate(() => window.jaGate?.actions ?? [])).toEqual(['connect']);
			releaseScripts();
			await expectConnected(page);
		});

		test('on Skip intro shows the page', async ({ page }) => {
			const releaseScripts = await holdClientEntry(page);
			await page.goto('/skills', { waitUntil: 'commit' });
			await clickEarly(skipButton(page));
			releaseScripts();
			await expectTerminalShown(page);
			await expectPageRevealed(page);
		});

		test('on the sound toggle keeps the choice, which connect then respects', async ({ page }) => {
			const releaseScripts = await holdClientEntry(page);
			await page.goto('/', { waitUntil: 'commit' });
			await expect(gateSoundToggle(page)).toHaveAttribute('aria-pressed', 'true');
			await clickEarly(gateSoundToggle(page));
			await clickEarly(gateSoundToggle(page));
			await clickEarly(connectButton(page));
			expect(await page.evaluate(() => window.jaGate?.actions ?? [])).toEqual([
				'sound-off',
				'sound-off',
				'connect',
			]);
			releaseScripts();
			await expectIntroPlaying(page);
			await expect(gateSoundToggle(page)).toHaveAttribute('aria-pressed', 'false');
			expect(await page.evaluate(() => localStorage.getItem('ja:sound'))).toBe('off');
			await page.keyboard.press('Escape');
			await expectTerminalShown(page);
			await expect(
				statusBar(page).getByRole('button', { name: SEED.labels.sound }),
			).toHaveAttribute('aria-pressed', 'false');
		});
	});

	test.describe('a key pressed on connect while the application starts', () => {
		/** Presses `key` on the focused connect button; `release` lets the held client entry arrive. */
		type Press = (page: Page, key: string, release: () => void) => Promise<void>;
		const moments: Record<string, Press> = {
			'after the key': async (page, key, release) => {
				await page.keyboard.press(key);
				release();
			},
			'while the key is down': async (page, key, release) => {
				await page.keyboard.down(key);
				release();
				await waitForApplicationGate(page);
				await page.keyboard.up(key);
			},
			'before the key': async (page, key, release) => {
				release();
				await waitForApplicationGate(page);
				await page.keyboard.press(key);
			},
		};
		for (const key of ['Enter', 'Space']) {
			for (const [moment, press] of Object.entries(moments)) {
				test(`${key} connects, the application starting ${moment}`, async ({ page }) => {
					await recordGateClicks(page);
					const release = await holdClientEntry(page);
					await page.goto('/', { waitUntil: 'commit' });
					await focusConnectEarly(page);
					await press(page, key, release);
					await expectConnected(page);
				});
			}

			test(`${key} pressed as soon as the gate shows connects, whenever the application starts`, async ({
				page,
			}) => {
				await recordGateClicks(page);
				await page.goto('/', { waitUntil: 'commit' });
				await expect(connectButton(page)).toBeFocused();
				await page.keyboard.press(key);
				await expectConnected(page);
			});
		}
	});

	test.describe('a key whose keydown comes before the application and its keypress after', () => {
		test.skip(
			({ browserName }) => browserName !== 'chromium',
			'only the DevTools protocol of Chromium sends the keydown and the keypress of a key apart',
		);

		const cases = [
			{ name: 'Enter on connect', key: PROTOCOL_ENTER, onConnect: true },
			{ name: 'Enter with no control focused', key: PROTOCOL_ENTER, onConnect: false },
			{ name: 'Space on connect', key: PROTOCOL_SPACE, onConnect: true },
		];
		for (const { name, key, onConnect } of cases) {
			test(`${name} connects and does not press Skip intro`, async ({ page }) => {
				await recordGateClicks(page);
				const release = await holdClientEntry(page);
				await page.goto('/', { waitUntil: 'commit' });
				await focusConnectEarly(page);
				if (!onConnect) {
					await connectButton(page).evaluate((button) => button.blur());
					await expect(connectButton(page)).not.toBeFocused();
				}
				const session = await page.context().newCDPSession(page);
				await protocolKeyDown(session, key);
				release();
				await waitForApplicationGate(page);
				await protocolKeyUp(session, key);
				await expectConnected(page);
			});
		}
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

	test.describe('at an address with a fragment, where browsers skip autofocus', () => {
		const section = SEED.legalSections.at(-1);
		if (section === undefined) {
			throw new Error('the seed has no legal section');
		}
		const address = `/legal#${section.slug}`;

		test('a first visit shows the gate with connect focused from its first frame, not scrolled', async ({
			page,
		}) => {
			await recordFirstGateFrame(page);
			await page.goto(address);
			await expect.poll(() => firstGateFrame(page)).toEqual(CONNECT_FOCUSED);
			await waitForTerminal(page);
			await expect(page.locator('html')).toHaveAttribute('data-gate', '');
			await expect(connectButton(page)).toBeFocused();
			expect(await page.evaluate(() => window.scrollY)).toBe(0);
		});

		test('connect has focus from the first frame of the gate, before the application runs', async ({
			page,
			browserName,
		}) => {
			await recordFirstGateFrame(page);
			const release = await holdClientEntry(page);
			await page.goto(address, { waitUntil: 'commit' });
			await expect(connectButton(page)).toBeAttached();
			if (browserName === 'webkit') {
				// WebKit holds the rendering of a page as sparse as the gate until its module scripts
				// have run: its first frame of the gate comes once the client entry has.
				release();
			}
			await expect.poll(() => firstGateFrame(page)).toEqual(CONNECT_FOCUSED);
			release();
			await waitForApplicationGate(page);
			// The load event comes once the client entry has run: browsers scroll to the target of
			// the fragment by then, and clear focus doing so.
			await page.waitForLoadState('load');
			await expect(connectButton(page)).toBeFocused();
		});

		test('connect has focus once the page has loaded after a key that moves no focus, pressed before the first frame of the gate', async ({
			page,
			browserName,
		}) => {
			await recordFirstGateFrame(page);
			await recordKeysBeforeFirstGateFrame(page);
			// The stylesheet, which blocks rendering, holds the first frame of the gate in Chromium and
			// Firefox, and WebKit holds it until the client entry has run. Firefox drops the key events
			// sent before its first paint.
			const { promise: styled, resolve: style } = Promise.withResolvers<void>();
			await page.route(STYLESHEET, async (route) => {
				await styled;
				await route.continue();
			});
			const release = await holdClientEntry(page);
			await page.goto(address, { waitUntil: 'commit' });
			// Found by its attribute: until the stylesheet has loaded, Firefox does not lay the page out
			// unless a script asks for its geometry, and a role query leaves out what is not laid out.
			await expect(page.locator('[data-gate-action="connect"]')).toBeAttached();
			await page.keyboard.press('Shift');
			const keys = await page.evaluate(() => window.keysBeforeFirstGateFrame ?? []);
			if (browserName !== 'firefox') {
				expect(keys, 'the key pressed before the first frame of the gate').toEqual(['Shift']);
			}
			style();
			release();
			await waitForApplicationGate(page);
			await page.waitForLoadState('load');
			await nextFrames(page);
			await expect(connectButton(page)).toBeFocused();
			expect(await page.evaluate(() => window.scrollY), 'the page not scrolled').toBe(0);
		});

		test.describe('focus moved before the page has loaded, which browsers clear as it loads', () => {
			test.beforeEach(async ({ page }) => {
				await readLayoutWhenParsed(page);
			});

			/**
			 * Opens the address with the client entry held, so that the page has
			 * not loaded, connect focused; returns the release of the client entry.
			 * Chromium and WebKit scroll to the target of the fragment, and clear
			 * focus doing so, once the page has been parsed and its style sheets
			 * have loaded: by the next frames, before connect is focused.
			 */
			async function openBeforeLoad(page: Page): Promise<() => void> {
				const release = await holdClientEntry(page);
				await page.goto(address, { waitUntil: 'domcontentloaded' });
				await nextFrames(page);
				await focusConnectEarly(page);
				expect(
					await page.evaluate(() => document.readyState),
					'the page is still loading',
				).not.toBe('complete');
				return release;
			}

			/** Lets the page load, then waits for the tasks its load event queues to have run. */
			async function load(page: Page, release: () => void): Promise<void> {
				release();
				await page.waitForLoadState('load');
				await nextFrames(page);
			}

			test('stays on the control Tab reached', async ({ page }) => {
				const release = await openBeforeLoad(page);
				await page.keyboard.press('Tab');
				await expect(skipButton(page)).toBeFocused();
				await load(page, release);
				await expect(skipButton(page)).toBeFocused();
			});

			test('stays on connect after a key that moves no focus', async ({ page }) => {
				const release = await openBeforeLoad(page);
				await page.keyboard.press('Shift');
				await load(page, release);
				await expect(connectButton(page)).toBeFocused();
			});

			test('stays on the control a click focused', async ({ page }) => {
				const release = await openBeforeLoad(page);
				await clickEarly(gateSoundToggle(page));
				await expect(gateSoundToggle(page)).toBeFocused();
				await load(page, release);
				await expect(gateSoundToggle(page)).toBeFocused();
			});

			test('a click on connect plays the intro, focus on Skip intro', async ({ page }) => {
				await recordGateClicks(page);
				const release = await openBeforeLoad(page);
				await clickEarly(connectButton(page));
				await load(page, release);
				await expectConnected(page);
			});

			test('stays on the page after a click on the gate away from its controls', async ({
				page,
			}) => {
				const release = await openBeforeLoad(page);
				await clickGateBackground(page);
				const onPage = (): Promise<boolean> =>
					page.evaluate(() => document.activeElement === document.body);
				expect(await onPage(), 'after the click').toBe(true);
				await load(page, release);
				expect(await onPage(), 'once the page has loaded').toBe(true);
			});
		});

		/** Ends the gate from the focused connect button. */
		type End = (page: Page) => Promise<void>;
		const ends: Record<string, End> = {
			Escape: async (page) => {
				await page.keyboard.press('Escape');
			},
			'Enter, then Escape during the intro,': async (page) => {
				await page.keyboard.press('Enter');
				await expectIntroPlaying(page);
				await expect(skipButton(page)).toBeFocused();
				await page.keyboard.press('Escape');
			},
		};
		for (const [way, end] of Object.entries(ends)) {
			test(`${way} shows the page at the target of the fragment, focus on the main area`, async ({
				page,
			}) => {
				await page.goto(address);
				await waitForTerminal(page);
				await expect(connectButton(page)).toBeFocused();
				await end(page);
				await expectTerminalShown(page);
				await expectPageRevealed(page);
				await expect(page).toHaveURL(new RegExp(`#${section.slug}$`));
				const heading = output(page).locator(`section#${section.slug} h2`);
				await expect(heading).toBeInViewport();
				expect(
					await heading.evaluate((element) => element.closest('[data-screen-hidden]') === null),
					'the section is on the screen shown',
				).toBe(true);
			});
		}
	});
});

/** Whether the inline script has found that the application cannot take the gate over. */
function gateFailed(page: Page): Promise<boolean> {
	return page.evaluate(() => window.jaGate?.failed ?? false);
}

/** Expects the gate shown, its page hidden, the application found unable to take it over. */
async function expectGateFailed(page: Page): Promise<void> {
	await expect.poll(() => gateFailed(page)).toBe(true);
	await expect(page.locator('html')).toHaveAttribute('data-gate', '');
	await expect(connectButton(page)).toBeVisible();
	await expect(page.locator('.terminal')).toBeHidden();
}

/**
 * Expects the page shown by the inline script as a skip shows it, without the
 * application: the gate gone, the cookie set, focus on the main area, the
 * intro never loaded; a reload then shows the page at once.
 */
async function expectPageWithoutApplication(
	page: Page,
	introChunks: readonly Request[],
): Promise<void> {
	await expectTerminalShown(page);
	await expect(page.getByRole('main')).toBeFocused();
	expect(await page.evaluate(() => window.jaGate?.ready), 'the inline script stopped').toBe(true);
	await expect(introLayer(page)).toHaveCount(0);
	expect(introChunks, 'requests for the intro').toEqual([]);
	await page.reload();
	await expect(page.locator('html')).not.toHaveAttribute('data-gate');
	await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

test.describe('a gate the application cannot take over', () => {
	const ways: Record<string, (page: Page) => Promise<void>> = {
		'Skip intro': (page) => skipButton(page).click(),
		Escape: (page) => page.keyboard.press('Escape'),
		'the connect button': (page) => connectButton(page).click(),
		'Enter on the connect button': (page) => connectButton(page).press('Enter'),
	};
	for (const [way, leave] of Object.entries(ways)) {
		test(`${way} shows the page when the client entry fails to load`, async ({ page }) => {
			const introChunks = recordIntroChunkRequests(page);
			await failClientEntry(page);
			await page.goto('/skills');
			expect(await gateFailed(page), 'found by the load event').toBe(true);
			await expectGateFailed(page);
			await leave(page);
			await expectPageWithoutApplication(page, introChunks);
		});
	}

	const earlyWays: Record<string, (page: Page) => Promise<void>> = {
		'a click on connect': (page) => clickEarly(connectButton(page)),
		Escape: async (page) => {
			await expect(skipButton(page)).toBeVisible();
			await page.keyboard.press('Escape');
		},
	};
	for (const [way, act] of Object.entries(earlyWays)) {
		test(`${way} before the client entry fails to load shows the page once it has failed`, async ({
			page,
		}) => {
			const introChunks = recordIntroChunkRequests(page);
			const { promise: held, resolve: fail } = Promise.withResolvers<void>();
			await failClientEntry(page, held);
			await page.goto('/skills', { waitUntil: 'commit' });
			await act(page);
			expect(await page.evaluate(() => window.jaGate?.actions.length)).toBe(1);
			await expect(page.locator('html')).toHaveAttribute('data-gate', '');
			fail();
			await expectPageWithoutApplication(page, introChunks);
		});
	}

	test.describe('with a client entry that throws', () => {
		// The client entry throws on the page with the gate, then on the same page reloaded.
		test.use({ pageErrors: [ENTRY_ERROR, ENTRY_ERROR] });

		test('Skip intro shows the page', async ({ page }) => {
			const introChunks = recordIntroChunkRequests(page);
			await replaceClientEntry(page, THROWING_ENTRY);
			await page.goto('/skills');
			expect(await gateFailed(page), 'found by the load event').toBe(true);
			await expectGateFailed(page);
			await skipButton(page).click();
			await expectPageWithoutApplication(page, introChunks);
		});
	});

	test('the page it shows scrolls as a document, with the keyboard from the main area', async ({
		page,
	}) => {
		await failClientEntry(page);
		await page.goto('/legal');
		await expectGateFailed(page);
		await skipButton(page).click();
		await expectTerminalShown(page);
		await expect(page.getByRole('main')).toBeFocused();
		await expectPageScrollsAsDocument(page);
		await page.keyboard.press('PageDown');
		await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
	});

	test('the page it shows opens at the target of its fragment, as a browser does', async ({
		page,
	}) => {
		const section = SEED.legalSections.at(-1);
		if (section === undefined) {
			throw new Error('the seed has no legal section');
		}
		await failClientEntry(page);
		await page.goto(`/legal#${section.slug}`);
		await expectGateFailed(page);
		await page.keyboard.press('Escape');
		await expectTerminalShown(page);
		await expect(page.getByRole('main')).toBeFocused();
		await expectPageScrollsAsDocument(page);
		const scrolled = await page.locator(`[id="${section.slug}"]`).evaluate((target) => ({
			top: target.getBoundingClientRect().top,
			scrollY: window.scrollY,
			maxScrollY: document.documentElement.scrollHeight - window.innerHeight,
		}));
		expect(scrolled.scrollY, 'the document scrolled').toBeGreaterThan(0);
		expect(
			Math.abs(scrolled.top) <= 1 || scrolled.scrollY >= scrolled.maxScrollY - 1,
			`the target at the top, or the document at its end: ${JSON.stringify(scrolled)}`,
		).toBe(true);
	});

	test.describe('with a client entry that starts once the page is shown', () => {
		// The client entry throws, so the gate lets the visitor through, then imports the real one.
		test.use({ pageErrors: [ENTRY_ERROR] });

		test('the application takes the page over', async ({ page }) => {
			const introChunks = recordIntroChunkRequests(page);
			await replaceClientEntry(page, LATE_ENTRY);
			await page.goto('/skills');
			await expectGateFailed(page);
			await page.keyboard.press('Escape');
			await expectTerminalShown(page);
			await startLate(page);
			await expect(page.locator('.gate'), 'the gate unmounted by the application').toHaveCount(0);
			await expect(page.locator('html')).not.toHaveAttribute('data-gate');
			await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
			const sound = statusBar(page).getByRole('button', { name: SEED.labels.sound });
			await expect(sound).toHaveAttribute('aria-pressed', 'true');
			await sound.click();
			await expect(sound, 'the sound toggle handled by the application').toHaveAttribute(
				'aria-pressed',
				'false',
			);
			expect(introChunks, 'requests for the intro').toEqual([]);
		});
	});

	test(`a client entry that does not start is given up ${START_TIMEOUT_MS} ms after load`, async ({
		page,
	}) => {
		const introChunks = recordIntroChunkRequests(page);
		await replaceClientEntry(page, IDLE_ENTRY);
		await page.goto('/skills');
		expect(await gateFailed(page), 'at the load event').toBe(false);
		await expectGateFailed(page);
		await page.keyboard.press('Escape');
		await expectPageWithoutApplication(page, introChunks);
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
