import type { CDPSession, Page, Request } from '@playwright/test';
import { CONTENT_ID } from '../app/lib/focus.ts';
import { gateSoundAction } from '../app/lib/gate.ts';
import { TERMINAL_CLASS } from '../app/lib/screens.ts';
import { START_TIMEOUT_MS } from '../app/lib/start.ts';
import { expect, INTRO_SEEN_COOKIE, test } from './support/fixtures.ts';
import { FOCUS_OUTLINE, focusOutline } from './support/focus-style.ts';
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
		/**
		 * Input that came before that rendering update, in order: the key of each
		 * `keydown`, and `mousedown` for each pointer press.
		 */
		inputBeforeFirstGateFrame?: string[];
	}
}

/**
 * Where focus is, whether it is visible, how far the page is scrolled and
 * whether the page under the gate is hidden in a rendering update.
 */
interface GateFrame {
	readonly connectFocused: boolean;
	/** Whether the focused element matches `:focus-visible`, which draws the focus outline. */
	readonly focusVisible: boolean;
	readonly scrollY: number;
	readonly pageHidden: boolean;
}

test.use({ introSeen: false });

/** The stylesheet of the website. */
const STYLESHEET = /\/assets\/[^/]+\.css$/;

/** Font files of the website, by face. */
const FACES =
	/\/assets\/(terminal-courier-prime|rain-biz-udgothic|trace-kosugi-maru)-400-[^/]+\.woff2$/;

/** Font files of the faces only the intro draws with. */
const INTRO_FACES = /\/assets\/(rain-biz-udgothic|trace-kosugi-maru)-400-[^/]+\.woff2$/;

/** The last section of `/legal`, which the fragment of an address names. */
function lastLegalSection(): (typeof SEED.legalSections)[number] {
	const section = SEED.legalSections.at(-1);
	if (section === undefined) {
		throw new Error('the seed has no legal section');
	}
	return section;
}

/**
 * Addresses of a first visit, by path and fragment: one without a fragment,
 * and one whose fragment names the last section of `/legal`.
 */
const ADDRESSES: readonly { readonly path: string; readonly fragment: string }[] = [
	{ path: '/', fragment: '' },
	{ path: '/legal', fragment: `#${lastLegalSection().slug}` },
];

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
	await page.addInitScript((terminalSelector) => {
		const observeFirstFrame = (button: Element): void => {
			const sizes = new ResizeObserver(() => {
				sizes.disconnect();
				const terminal = document.querySelector(terminalSelector);
				window.firstGateFrame = {
					connectFocused: document.activeElement === button,
					focusVisible: document.activeElement?.matches(':focus-visible') ?? false,
					scrollY: window.scrollY,
					pageHidden: terminal !== null && getComputedStyle(terminal).visibility === 'hidden',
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
	}, `.${TERMINAL_CLASS}`);
}

/**
 * Records in `window.inputBeforeFirstGateFrame` the keys pressed and the
 * pointer presses before the first rendering update that lays the connect
 * button out (`recordFirstGateFrame`).
 */
async function recordInputBeforeFirstGateFrame(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const input: string[] = [];
		window.inputBeforeFirstGateFrame = input;
		const record = (event: Event): void => {
			if (window.firstGateFrame === undefined) {
				input.push(event instanceof KeyboardEvent ? event.key : event.type);
			}
		};
		document.addEventListener('keydown', record, true);
		document.addEventListener('mousedown', record, true);
	});
}

function firstGateFrame(page: Page): Promise<GateFrame | null> {
	return page.evaluate(() => window.firstGateFrame ?? null);
}

/**
 * The first frame of the gate as it must be: connect focused, with visible
 * focus, the page not scrolled, and the page under the gate hidden.
 */
const CONNECT_FOCUSED: GateFrame = {
	connectFocused: true,
	focusVisible: true,
	scrollY: 0,
	pageHidden: true,
};

/** Holds the stylesheet, which blocks rendering; returns its release. */
async function holdStylesheet(page: Page): Promise<() => void> {
	const { promise: styled, resolve: style } = Promise.withResolvers<void>();
	await page.route(STYLESHEET, async (route) => {
		await styled;
		await route.continue();
	});
	return style;
}

/**
 * Reads the layout of the page once the gate's connect button is parsed, as a
 * script of the page can. Firefox then lays the page out, and renders it,
 * before its stylesheet has loaded.
 */
async function readLayoutWhenGateParsed(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const insertions = new MutationObserver(() => {
			if (document.querySelector('[data-gate-action="connect"]') !== null) {
				insertions.disconnect();
				document.documentElement.getBoundingClientRect();
			}
		});
		insertions.observe(document, { childList: true, subtree: true });
	});
}

/**
 * Why no test presses a key or clicks in Firefox before the first frame of
 * the gate. Firefox handles key and pointer events only once it has laid the
 * page out, and runs the first frame of the gate at its next rendering update,
 * which a test cannot hold back until the input has come: a long paint
 * suppression delays the paint, not that update. Before the stylesheet has
 * loaded, Firefox lays the page out only when a script reads the layout, as
 * the DOM snapshots of a trace do before each action; without such a script
 * it drops the input.
 */
const FIREFOX_INPUT_BEFORE_FIRST_FRAME =
	'Firefox handles a key or a click only once it has laid the page out, and runs the first frame of the gate right after';

/** What the visitor does before the first frame of the gate. */
interface EarlyInput {
	/** How a test names it. */
	readonly name: string;
	/** What `window.inputBeforeFirstGateFrame` records of it. */
	readonly recorded: readonly string[];
	readonly send: (page: Page) => Promise<void>;
}

/** Presses `keys` one after the other, each as `page.keyboard.press` names it (`Shift+Tab`). */
function pressing(...keys: readonly string[]): EarlyInput {
	return {
		name: keys.join(', '),
		recorded: keys.flatMap((key) => key.split('+')),
		send: async (page) => {
			for (const key of keys) {
				await page.keyboard.press(key);
			}
		},
	};
}

/**
 * A click at the top left corner of the window, away from the gate's
 * controls: on the gate once it is laid out, and before then on the root of
 * the document, the page under the gate being hidden.
 */
const CLICK_AWAY: EarlyInput = {
	name: 'a click away from the controls',
	recorded: ['mousedown'],
	send: (page) => page.mouse.click(2, 2),
};

/**
 * Opens `address` with the stylesheet held, and the client entry too when
 * `entryHeld`, until the release this returns. The stylesheet holds the first
 * frame of the gate in Chromium; WebKit renders it once the resources that
 * hold its load event have loaded, after the client entry, and after the
 * stylesheet when it is the last of them to load.
 */
async function holdFirstGateFrame(
	page: Page,
	address: string,
	entryHeld: boolean,
): Promise<() => void> {
	await recordFirstGateFrame(page);
	await recordInputBeforeFirstGateFrame(page);
	const releaseStylesheet = await holdStylesheet(page);
	const releaseEntry = entryHeld ? await holdClientEntry(page) : () => {};
	await page.goto(address, { waitUntil: 'commit' });
	// Found by its attribute: nothing of the page has been rendered yet.
	await expect(page.locator('[data-gate-action="connect"]')).toBeAttached();
	return () => {
		releaseStylesheet();
		releaseEntry();
	};
}

/** Sends `input` and expects it to have come before the first frame of the gate. */
async function sendBeforeFirstGateFrame(page: Page, input: EarlyInput): Promise<void> {
	await input.send(page);
	expect(
		await page.evaluate(() => window.inputBeforeFirstGateFrame ?? []),
		'the input sent before the first frame of the gate',
	).toEqual(input.recorded);
}

/** The focused element: the action of a control of the gate, or else its tag name. */
function focusedElement(page: Page): Promise<string> {
	return page.evaluate(() => {
		const active = document.activeElement;
		return active?.getAttribute('data-gate-action') ?? active?.tagName.toLowerCase() ?? 'none';
	});
}

/**
 * Elements left with `tabindex="-1"` that do not have focus, the main area
 * aside, which the server renders so.
 */
function strayTabIndexes(page: Page): Promise<readonly string[]> {
	return page.evaluate(
		(contentId) =>
			Array.from(document.querySelectorAll('[tabindex="-1"]'))
				.filter((element) => element.id !== contentId && element !== document.activeElement)
				.map((element) => element.id || element.tagName.toLowerCase()),
		CONTENT_ID,
	);
}

/** Address of the script that holds the parser of a document (`holdParserAfterHead`). */
const PARSER_HOLD = '/e2e-parser-hold.js';

/**
 * Serves the document at `path` with a script at the end of its `<head>`,
 * after the start and gate scripts, that blocks the parser until the release
 * this returns: the body, the gate's markup with it, is parsed only then, as
 * when it is slow to arrive. The script carries the nonce of the document, so
 * that its content security policy lets it load.
 */
async function holdParserAfterHead(page: Page, path: string): Promise<() => void> {
	const { promise: released, resolve: release } = Promise.withResolvers<void>();
	await page.route(PARSER_HOLD, async (route) => {
		await released;
		await route.fulfill({ contentType: 'text/javascript', body: '' });
	});
	await page.route(path, async (route) => {
		const response = await route.fetch();
		const headers = Object.fromEntries(
			Object.entries(response.headers()).filter(
				([name]) => name !== 'content-encoding' && name !== 'content-length',
			),
		);
		const html = await response.text();
		const nonce = /<script nonce="([^"]+)"/.exec(html)?.[1];
		if (nonce === undefined) {
			throw new Error(`the document at ${path} has no inline script`);
		}
		const hold = `<script nonce="${nonce}" src="${PARSER_HOLD}"></script>`;
		await route.fulfill({ response, headers, body: html.replace('</head>', `${hold}</head>`) });
	});
	return release;
}

function gateClicks(page: Page): Promise<readonly string[]> {
	return page.evaluate(() => window.gateClicks ?? []);
}

/**
 * Focuses the connect button before the application runs. Until the
 * resources that hold the load event have loaded WebKit renders no frame, in
 * which the inline script would focus it, so the test focuses it as the
 * script does in the other browsers.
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

	test('hides the page under it from its first frame, also when Firefox renders it before the stylesheet has loaded', async ({
		page,
		browserName,
	}) => {
		test.skip(
			browserName !== 'firefox',
			'only Firefox renders a page before its stylesheet has loaded, once a script reads the layout',
		);
		await recordFirstGateFrame(page);
		await readLayoutWhenGateParsed(page);
		const releaseStylesheet = await holdStylesheet(page);
		await page.goto('/', { waitUntil: 'commit' });
		await expect
			.poll(() => firstGateFrame(page), 'the first frame of the gate, the stylesheet held')
			.toEqual(CONNECT_FOCUSED);
		releaseStylesheet();
		await waitForTerminal(page);
		await expect(page.locator('.terminal')).toBeHidden();
	});

	test.describe('connect focused, with visible focus, from the first frame of the gate', () => {
		/** A resource of the document held until the document has come as far as it lets it. */
		interface Hold {
			readonly hold: (page: Page, path: string) => Promise<() => void>;
			readonly until: (page: Page) => Promise<void>;
		}
		const gateParsed = async (page: Page): Promise<void> => {
			await expect(page.locator('[data-gate-action="connect"]')).toBeAttached();
		};
		const holds: Record<string, Hold> = {
			'nothing held': { hold: async () => () => {}, until: async () => {} },
			'the stylesheet loading last': { hold: (page) => holdStylesheet(page), until: gateParsed },
			'the body held': {
				hold: (page, path) => holdParserAfterHead(page, path),
				until: async (page) => {
					await expect
						.poll(
							() => page.evaluate(() => window.jaStart !== undefined),
							'the start script has run',
						)
						.toBe(true);
				},
			},
		};
		for (const { path, fragment } of ADDRESSES) {
			for (const [held, { hold, until }] of Object.entries(holds)) {
				test(`at ${path}${fragment}, ${held}, the page not scrolled`, async ({ page }) => {
					await recordFirstGateFrame(page);
					const release = await hold(page, path);
					await page.goto(`${path}${fragment}`, { waitUntil: 'commit' });
					await until(page);
					release();
					await expect.poll(() => firstGateFrame(page)).toEqual(CONNECT_FOCUSED);
					await waitForApplicationGate(page);
					await page.waitForLoadState('load');
					await nextFrames(page);
					await expect(connectButton(page)).toBeFocused();
					expect(await focusOutline(connectButton(page)), 'once the page has loaded').toEqual(
						FOCUS_OUTLINE,
					);
					expect(await page.evaluate(() => window.scrollY), 'the page not scrolled').toBe(0);
				});
			}

			test(`at ${path}${fragment}, before the application runs`, async ({ page, browserName }) => {
				await recordFirstGateFrame(page);
				const release = await holdClientEntry(page);
				await page.goto(`${path}${fragment}`, { waitUntil: 'commit' });
				await expect(connectButton(page)).toBeAttached();
				if (browserName === 'webkit') {
					// WebKit renders no frame of a page as sparse as the gate until the resources that
					// hold its load event have loaded: its first frame of the gate comes once the client
					// entry has loaded.
					release();
				}
				await expect.poll(() => firstGateFrame(page)).toEqual(CONNECT_FOCUSED);
				release();
				await waitForApplicationGate(page);
				// The load event comes once the client entry has run: at an address with a fragment,
				// browsers have scrolled to its target by then, and may have cleared focus doing so.
				await page.waitForLoadState('load');
				await nextFrames(page);
				await expect(connectButton(page)).toBeFocused();
			});
		}
	});

	test.describe('focus moved before the first frame of the gate', () => {
		test.skip(({ browserName }) => browserName === 'firefox', FIREFOX_INPUT_BEFORE_FIRST_FRAME);

		const fragmentAddress = `/legal#${lastLegalSection().slug}`;
		/**
		 * Each case holds the stylesheet, which holds the first frame of the gate
		 * in Chromium, and the client entry too unless the stylesheet is to load
		 * last. WebKit renders that frame once the resources that hold the load
		 * event have loaded; when the stylesheet loads last, it scrolls to the
		 * target of the address's fragment only after the load event and that
		 * frame, and clears focus doing so.
		 */
		const cases: readonly {
			readonly address: string;
			readonly entryHeld: boolean;
			readonly input: EarlyInput;
			/** The control of the gate focus is left on, by its action, or `body`. */
			readonly focus: string;
		}[] = [
			{ address: '/', entryHeld: true, input: pressing('Tab'), focus: 'connect' },
			{ address: fragmentAddress, entryHeld: true, input: pressing('Tab'), focus: 'connect' },
			{ address: '/', entryHeld: true, input: pressing('Tab', 'Tab'), focus: 'skip' },
			{ address: '/', entryHeld: true, input: pressing('Shift+Tab'), focus: gateSoundAction(true) },
			{ address: '/', entryHeld: true, input: CLICK_AWAY, focus: 'body' },
			{ address: fragmentAddress, entryHeld: false, input: pressing('Tab'), focus: 'connect' },
			{
				address: fragmentAddress,
				entryHeld: false,
				input: pressing('Shift+Tab'),
				focus: gateSoundAction(true),
			},
			{ address: fragmentAddress, entryHeld: false, input: CLICK_AWAY, focus: 'body' },
		];
		for (const { address, entryHeld, input, focus } of cases) {
			const loadingLast = entryHeld ? '' : ', the stylesheet loading last';
			const left = focus === 'body' ? 'the page' : focus;
			test(`${input.name} at ${address}${loadingLast} leaves focus on ${left}, also once the page has loaded`, async ({
				page,
			}) => {
				const release = await holdFirstGateFrame(page, address, entryHeld);
				await sendBeforeFirstGateFrame(page, input);
				expect(await focusedElement(page), 'after the input').toBe(focus);
				release();
				await waitForApplicationGate(page);
				await page.waitForLoadState('load');
				await nextFrames(page);
				expect(await focusedElement(page), 'once the page has loaded').toBe(focus);
				expect(await strayTabIndexes(page), 'elements left with tabindex="-1"').toEqual([]);
				expect(await page.evaluate(() => window.scrollY), 'the page not scrolled').toBe(0);
			});
		}
	});

	test.describe('Tab pressed before the gate is parsed, which finds nothing to focus', () => {
		for (const { path, fragment } of ADDRESSES) {
			test(`focuses connect once it is parsed, which keeps focus once the page has loaded, at ${path}${fragment}`, async ({
				page,
			}) => {
				await recordInputBeforeFirstGateFrame(page);
				const release = await holdParserAfterHead(page, path);
				await page.goto(`${path}${fragment}`, { waitUntil: 'commit' });
				await expect
					.poll(() => page.evaluate(() => window.jaStart !== undefined), 'the start script has run')
					.toBe(true);
				// Firefox handles a key only once it has laid the page out.
				await page.evaluate(() => document.documentElement.getBoundingClientRect());
				await page.keyboard.press('Tab');
				expect(
					await page.evaluate(() => ({
						input: window.inputBeforeFirstGateFrame ?? [],
						gateParsed: document.querySelector('[data-gate-action="connect"]') !== null,
						nothingFocused: document.activeElement === document.body,
					})),
					'the key pressed before the gate is parsed, focusing nothing',
				).toEqual({ input: ['Tab'], gateParsed: false, nothingFocused: true });
				release();
				await waitForApplicationGate(page);
				await page.waitForLoadState('load');
				await nextFrames(page);
				expect(await focusedElement(page), 'once the page has loaded').toBe('connect');
				expect(await strayTabIndexes(page), 'elements left with tabindex="-1"').toEqual([]);
			});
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

	test.describe('at an address with a fragment', () => {
		const section = lastLegalSection();
		const address = `/legal#${section.slug}`;

		test('connect has focus once the page has loaded after a key that moves no focus, pressed before the first frame of the gate', async ({
			page,
			browserName,
		}) => {
			test.skip(browserName === 'firefox', FIREFOX_INPUT_BEFORE_FIRST_FRAME);
			const release = await holdFirstGateFrame(page, address, true);
			await sendBeforeFirstGateFrame(page, pressing('Shift'));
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
			 * have loaded: in Chromium by the next frames, before connect is
			 * focused. WebKit renders no frame of a page as sparse as the gate, the
			 * page under it hidden, before the resources that hold its load event
			 * have loaded. It scrolls at the end of parsing, or in a task it queues
			 * once the last style sheet has loaded, and sets the target (`:target`)
			 * in the same step: there connect is focused once the target matches
			 * `:target`.
			 */
			async function openBeforeLoad(page: Page, browserName: string): Promise<() => void> {
				const release = await holdClientEntry(page);
				await page.goto(address, { waitUntil: 'domcontentloaded' });
				if (browserName === 'webkit') {
					await expect
						.poll(() => page.evaluate(() => document.querySelector(':target') !== null))
						.toBe(true);
				} else {
					await nextFrames(page);
				}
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

			test('stays on the control Tab reached', async ({ page, browserName }) => {
				const release = await openBeforeLoad(page, browserName);
				await page.keyboard.press('Tab');
				await expect(skipButton(page)).toBeFocused();
				await load(page, release);
				await expect(skipButton(page)).toBeFocused();
			});

			test('stays on connect after a key that moves no focus', async ({ page, browserName }) => {
				const release = await openBeforeLoad(page, browserName);
				await page.keyboard.press('Shift');
				await load(page, release);
				await expect(connectButton(page)).toBeFocused();
			});

			test('stays on the control a click focused', async ({ page, browserName }) => {
				const release = await openBeforeLoad(page, browserName);
				await clickEarly(gateSoundToggle(page));
				await expect(gateSoundToggle(page)).toBeFocused();
				await load(page, release);
				await expect(gateSoundToggle(page)).toBeFocused();
			});

			test('a click on connect plays the intro, focus on Skip intro', async ({
				page,
				browserName,
			}) => {
				await recordGateClicks(page);
				const release = await openBeforeLoad(page, browserName);
				await clickEarly(connectButton(page));
				await load(page, release);
				await expectConnected(page);
			});

			test('stays on the page after a click on the gate away from its controls', async ({
				page,
				browserName,
			}) => {
				const release = await openBeforeLoad(page, browserName);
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
