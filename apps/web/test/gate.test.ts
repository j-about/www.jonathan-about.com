// @vitest-environment happy-dom

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONTENT_ID } from '../app/lib/focus.ts';
import {
	GATE_ACTION_ATTRIBUTE,
	GATE_ATTRIBUTE,
	GATE_CLASS,
	GATE_SCRIPT,
	GATE_STYLE,
	type GateKeyEvent,
	type GateKeyResponse,
	type GateQueue,
	gateKeyResponse,
	gateSoundAction,
	introSeen,
	takeQueuedGateActions,
} from '../app/lib/gate.ts';
import { SCREENS_ATTRIBUTE, TERMINAL_CLASS } from '../app/lib/screens.ts';
import { START_SCRIPT, START_TIMEOUT_MS } from '../app/lib/start.ts';

/**
 * Runs the inline script of `<head>` of a document with the gate as the
 * browser does, in the document's global scope: the start script, then the
 * gate's.
 */
function runGateScript(): void {
	new Function(`${START_SCRIPT}${GATE_SCRIPT}`)();
}

/**
 * Leaves the document as before the inline script ran: its listeners stay on
 * the document and the window, so its state is marked started, focus moved by
 * the visitor, and its queue ready, which makes them leave every event alone
 * and give focus to nothing.
 */
function retireGateScript(): void {
	if (window.jaStart !== undefined) {
		window.jaStart.started = true;
		window.jaStart.focusMoved = true;
	}
	if (window.jaGate !== undefined) {
		window.jaGate.ready = true;
	}
	Reflect.deleteProperty(window, 'jaStart');
	Reflect.deleteProperty(window, 'jaGate');
	document.documentElement.removeAttribute(GATE_ATTRIBUTE);
	// biome-ignore lint/suspicious/noDocumentCookie: the inline script reads and sets `document.cookie`.
	document.cookie = 'ja_intro=; Path=/; Max-Age=0';
}

/** The gate as the server renders it, with a link and a field standing for any other control. */
function renderGate(): Record<
	'connect' | 'connectLabel' | 'skip' | 'sound' | 'other' | 'link' | 'field',
	HTMLElement
> {
	document.body.innerHTML = `
		<section>
			<button type="button" ${GATE_ACTION_ATTRIBUTE}="connect"><span>[ Click to connect ]</span></button>
			<button type="button" ${GATE_ACTION_ATTRIBUTE}="skip">Skip intro</button>
			<button type="button" ${GATE_ACTION_ATTRIBUTE}="${gateSoundAction(true)}" aria-pressed="true">[ sound ]</button>
		</section>
		<button type="button" data-action="sound" aria-pressed="true">[ sound ]</button>
		<a href="/legal">legal</a>
		<input type="text" aria-label="command">`;
	const find = (selector: string): HTMLElement => {
		const element = document.querySelector<HTMLElement>(selector);
		if (element === null) {
			throw new Error(`the gate has no ${selector}`);
		}
		return element;
	};
	return {
		connect: find(`[${GATE_ACTION_ATTRIBUTE}="connect"]`),
		connectLabel: find(`[${GATE_ACTION_ATTRIBUTE}="connect"] span`),
		skip: find(`[${GATE_ACTION_ATTRIBUTE}="skip"]`),
		sound: find(`[${GATE_ACTION_ATTRIBUTE}^="sound"]`),
		other: find(`[data-action="sound"]:not([${GATE_ACTION_ATTRIBUTE}])`),
		link: find('a'),
		field: find('input'),
	};
}

/**
 * What the inline script did with an event: the actions it recorded, whether
 * it cancelled the event, and whether the event went on to its target.
 */
interface Handling {
	readonly recorded: readonly string[];
	readonly cancelled: boolean;
	readonly reachedTarget: boolean;
}

function queue(): GateQueue {
	const recorded = window.jaGate;
	if (recorded === undefined) {
		throw new Error('the inline script set no queue');
	}
	return recorded;
}

/** Dispatches `event` on `target` with an empty queue; reports what the inline script did. */
function dispatch(target: HTMLElement, event: Event, cancelledBefore: boolean): Handling {
	queue().actions.length = 0;
	let reachedTarget = false;
	const listener = (): void => {
		reachedTarget = true;
	};
	target.addEventListener(event.type, listener);
	target.dispatchEvent(event);
	target.removeEventListener(event.type, listener);
	return {
		recorded: [...queue().actions],
		cancelled: event.defaultPrevented && !cancelledBefore,
		reachedTarget,
	};
}

/** Dispatches a `keydown` on `target`, cancelled beforehand when `defaultPrevented`. */
function pressKey(
	target: HTMLElement,
	init: KeyboardEventInit & { defaultPrevented: boolean },
): Handling {
	const { defaultPrevented, ...eventInit } = init;
	const event = new KeyboardEvent('keydown', { ...eventInit, bubbles: true, cancelable: true });
	if (defaultPrevented) {
		event.preventDefault();
	}
	return dispatch(target, event, defaultPrevented);
}

function click(target: HTMLElement): Handling {
	return dispatch(target, new MouseEvent('click', { bubbles: true, cancelable: true }), false);
}

/** What the application does with the same key on the gate, as the inline script must. */
function expectedHandling(response: GateKeyResponse): Handling {
	switch (response) {
		case 'none':
			return { recorded: [], cancelled: false, reachedTarget: true };
		case 'cancel':
			return { recorded: [], cancelled: true, reachedTarget: false };
		default:
			return { recorded: [response], cancelled: true, reachedTarget: false };
	}
}

const KEYS = ['Enter', ' ', 'Escape', 'Tab', 'a'] as const;
const MODIFIERS = [{}, { shiftKey: true }, { altKey: true }, { ctrlKey: true }, { metaKey: true }];

describe('GATE_SCRIPT', () => {
	beforeAll(() => {
		Reflect.deleteProperty(window, 'jaGate');
		document.documentElement.removeAttribute(GATE_ATTRIBUTE);
		runGateScript();
	});

	afterAll(() => {
		retireGateScript();
		document.body.replaceChildren();
	});

	beforeEach(() => {
		queue().ready = false;
	});

	it('shows the gate before first paint', () => {
		expect(document.documentElement.hasAttribute(GATE_ATTRIBUTE)).toBe(true);
		expect(queue()).toEqual({ actions: [], ready: false, failed: false });
	});

	it('applies the gate key rule of the application to every key, until the application takes over', () => {
		const targets = renderGate();
		const cases: string[] = [];
		for (const [name, target] of Object.entries({ body: document.body, ...targets })) {
			for (const key of KEYS) {
				for (const modifiers of MODIFIERS) {
					for (const repeat of [false, true]) {
						for (const defaultPrevented of [false, true]) {
							const init = { key, repeat, ...modifiers, defaultPrevented };
							const event: GateKeyEvent = {
								key,
								repeat,
								altKey: modifiers.altKey ?? false,
								ctrlKey: modifiers.ctrlKey ?? false,
								metaKey: modifiers.metaKey ?? false,
								defaultPrevented,
								target,
							};
							const expected = expectedHandling(gateKeyResponse(event, 'gate'));
							const label = `${JSON.stringify(init)} on ${name}`;
							expect(pressKey(target, init), label).toEqual(expected);
							cases.push(label);
						}
					}
				}
			}
		}
		expect(cases).toHaveLength(8 * KEYS.length * MODIFIERS.length * 2 * 2);
	});

	it('takes Enter on no control and Escape anywhere, and leaves Enter on a control to it', () => {
		const { connect, skip, sound } = renderGate();
		const plain = { repeat: false, defaultPrevented: false };
		const taken = (action: string): Handling => ({
			recorded: [action],
			cancelled: true,
			reachedTarget: false,
		});
		const left: Handling = { recorded: [], cancelled: false, reachedTarget: true };
		expect(pressKey(document.body, { key: 'Enter', ...plain })).toEqual(taken('connect'));
		for (const control of [connect, skip, sound]) {
			expect(pressKey(control, { key: 'Enter', ...plain })).toEqual(left);
			expect(pressKey(control, { key: ' ', ...plain })).toEqual(left);
		}
		expect(pressKey(connect, { key: 'Escape', ...plain })).toEqual(taken('skip'));
		expect(pressKey(connect, { key: 'Enter', repeat: true, defaultPrevented: false })).toEqual({
			recorded: [],
			cancelled: true,
			reachedTarget: false,
		});
	});

	it('takes the clicks on the gate buttons, and leaves the others to the page', () => {
		const { connectLabel, skip, sound, other, link } = renderGate();
		expect(click(connectLabel)).toEqual({
			recorded: ['connect'],
			cancelled: false,
			reachedTarget: false,
		});
		expect(click(skip)).toEqual({ recorded: ['skip'], cancelled: false, reachedTarget: false });
		expect(click(sound)).toEqual({
			recorded: ['sound-off'],
			cancelled: false,
			reachedTarget: false,
		});
		for (const target of [other, link, document.body]) {
			expect(click(target)).toEqual({ recorded: [], cancelled: false, reachedTarget: true });
		}
	});

	it('hands the last sound choice and the last connect or skip to the application, once', () => {
		renderGate();
		queue().actions.push('sound-off', 'connect', 'sound-on', 'skip', 'sound-off');
		expect(takeQueuedGateActions()).toEqual({ action: 'skip', soundEnabled: false });
		expect(queue()).toEqual({ actions: [], ready: true, failed: false });
		expect(takeQueuedGateActions()).toEqual({ action: null, soundEnabled: null });
		queue().actions.push('sound-on');
		expect(takeQueuedGateActions()).toEqual({ action: null, soundEnabled: true });
	});

	it('leaves every event to the application once it has taken over', () => {
		const { connect, sound } = renderGate();
		takeQueuedGateActions();
		expect(queue().ready).toBe(true);
		const untouched: Handling = { recorded: [], cancelled: false, reachedTarget: true };
		for (const key of ['Enter', 'Escape']) {
			expect(pressKey(document.body, { key, repeat: false, defaultPrevented: false })).toEqual(
				untouched,
			);
		}
		expect(pressKey(connect, { key: 'Enter', repeat: true, defaultPrevented: false })).toEqual(
			untouched,
		);
		expect(click(connect)).toEqual(untouched);
		expect(click(sound)).toEqual(untouched);
	});
});

describe('GATE_SCRIPT after the intro was seen', () => {
	it('leaves the page as it is', () => {
		Reflect.deleteProperty(window, 'jaGate');
		document.documentElement.removeAttribute(GATE_ATTRIBUTE);
		// biome-ignore lint/suspicious/noDocumentCookie: the inline script reads `document.cookie`.
		document.cookie = 'ja_intro=seen; Path=/';
		runGateScript();
		expect(document.documentElement.hasAttribute(GATE_ATTRIBUTE)).toBe(false);
		expect(window.jaGate).toBeUndefined();
		retireGateScript();
	});
});

describe('GATE_SCRIPT giving focus to the connect button', () => {
	/** Animation frame callbacks requested and not run yet. */
	let frames: FrameRequestCallback[] = [];

	/** Runs the frame callbacks requested so far, as the next rendering update does. */
	function nextFrame(): void {
		const due = frames;
		frames = [];
		for (const callback of due) {
			callback(performance.now());
		}
	}

	beforeEach(() => {
		frames = [];
		vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
			frames.push(callback);
			return frames.length;
		});
		Reflect.deleteProperty(window, 'jaGate');
		document.documentElement.removeAttribute(GATE_ATTRIBUTE);
		document.body.replaceChildren();
		runGateScript();
	});

	afterEach(() => {
		vi.restoreAllMocks();
		retireGateScript();
		document.body.replaceChildren();
	});

	it('focuses it, without scrolling, at the first frame it is in the document', () => {
		nextFrame();
		expect(frames, 'waiting for the button').toHaveLength(1);
		const { connect } = renderGate();
		const focus = vi.spyOn(connect, 'focus');
		nextFrame();
		expect(document.activeElement).toBe(connect);
		expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
		expect(frames, 'done').toHaveLength(0);
	});

	it('focuses it after a key pressed before then that moves no focus', () => {
		document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }));
		nextFrame();
		const { connect } = renderGate();
		nextFrame();
		expect(document.activeElement).toBe(connect);
	});

	it('focuses it after a Tab pressed before then that finds nothing to focus', () => {
		vi.useFakeTimers({ toFake: ['setTimeout'] });
		try {
			nextFrame();
			// Before the gate's markup is parsed, nothing takes focus: the page under it is hidden.
			document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
			vi.advanceTimersByTime(0);
			const { connect } = renderGate();
			nextFrame();
			expect(document.activeElement).toBe(connect);
		} finally {
			vi.useRealTimers();
		}
	});

	it('leaves focus to the visitor once Tab or a pointer press has moved it', () => {
		const presses: Record<string, () => HTMLElement> = {
			// A Tab to `Skip intro`, cleared by the browser as it scrolls to the target of the fragment.
			Tab: () => {
				const { connect, skip } = renderGate();
				document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
				skip.focus();
				skip.blur();
				return connect;
			},
			// A pointer press before the gate's markup is parsed.
			'a pointer press': () => {
				document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
				return renderGate().connect;
			},
		};
		for (const [press, act] of Object.entries(presses)) {
			nextFrame();
			const connect = act();
			nextFrame();
			expect(document.activeElement, press).not.toBe(connect);
			expect(frames, press).toHaveLength(0);
			retireGateScript();
			document.body.replaceChildren();
			runGateScript();
		}
	});

	it('leaves focus on what has it, and leaves the button to the visitor afterwards', () => {
		const { connect, link } = renderGate();
		link.focus();
		nextFrame();
		expect(document.activeElement).toBe(link);
		link.blur();
		nextFrame();
		expect(document.activeElement).not.toBe(connect);
		expect(frames).toHaveLength(0);
	});

	it('focuses nothing once the gate no longer shows', () => {
		const { connect } = renderGate();
		document.documentElement.removeAttribute(GATE_ATTRIBUTE);
		nextFrame();
		expect(document.activeElement).not.toBe(connect);
		expect(frames).toHaveLength(0);
	});

	it('stops waiting for the button once the application has taken over', () => {
		nextFrame();
		queue().ready = true;
		nextFrame();
		expect(frames).toHaveLength(0);
	});

	describe('after the load event, where the browser has cleared focus scrolling to the target of the fragment', () => {
		beforeEach(() => {
			vi.useFakeTimers();
			// The gate shows its controls in the window, over the page.
			vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
				DOMRect.fromRect({ x: 0, y: 40, width: 100, height: 20 }),
			);
		});

		afterEach(() => {
			vi.useRealTimers();
		});

		/** Renders the gate, focuses the button at the first frame, then clears focus as the browser does. */
		function focusThenClear(): ReturnType<typeof renderGate> {
			const gate = renderGate();
			nextFrame();
			expect(document.activeElement).toBe(gate.connect);
			gate.connect.blur();
			return gate;
		}

		/** Fires the load event, then runs the tasks it queued. */
		function load(): void {
			window.dispatchEvent(new Event('load'));
			vi.runAllTimers();
		}

		it('gives the button focus again, without scrolling, in a task queued from the load event', () => {
			const { connect } = focusThenClear();
			const focus = vi.spyOn(connect, 'focus');
			window.dispatchEvent(new Event('load'));
			expect(document.activeElement, 'during the load event').not.toBe(connect);
			vi.runAllTimers();
			expect(document.activeElement).toBe(connect);
			expect(focus).toHaveBeenCalledWith({ preventScroll: true });
		});

		it('also once the application has taken over the gate', () => {
			const { connect } = focusThenClear();
			queue().ready = true;
			load();
			expect(document.activeElement).toBe(connect);
		});

		it('leaves focus where it is when something has it', () => {
			const { connect, link } = focusThenClear();
			link.focus();
			load();
			expect(document.activeElement).not.toBe(connect);
		});

		it('also after a key pressed that moved no focus', () => {
			const { connect } = renderGate();
			nextFrame();
			document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }));
			vi.runAllTimers();
			connect.blur();
			load();
			expect(document.activeElement).toBe(connect);
		});

		it('gives focus back to the control the visitor moved it to', () => {
			const { sound } = renderGate();
			nextFrame();
			document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
			sound.focus();
			vi.runAllTimers();
			sound.blur();
			load();
			expect(document.activeElement).toBe(sound);
		});

		it('leaves focus on the page when a pointer pressed away from the controls moved it there', () => {
			const { connect } = renderGate();
			nextFrame();
			document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
			connect.blur();
			load();
			expect(document.activeElement).toBe(document.body);
		});

		it('focuses nothing once the application has removed the button', () => {
			const { connect } = focusThenClear();
			connect.remove();
			load();
			expect(document.activeElement).toBe(document.body);
		});
	});
});

/** Path of the client entry of the page rendered by `renderPage`. */
const ENTRY = '/assets/entry.client-test.js';

/** Path of a module the client entry imports, which the page preloads. */
const IMPORTED = '/assets/chunk-test.js';

/** Id of a section of the page rendered by `renderPage`, which a fragment can name. */
const SECTION_ID = 'section';

/**
 * The gate over the page, as the server renders them: the terminal and its
 * main area with a section, the client entry and the preload of a module it
 * imports, with an image and a classic script standing for the other
 * resources of the document.
 */
function renderPage(): {
	readonly section: HTMLElement;
	readonly entry: HTMLScriptElement;
	readonly preload: HTMLLinkElement;
	readonly image: HTMLImageElement;
	readonly classic: HTMLScriptElement;
} & ReturnType<typeof renderGate> {
	const gate = renderGate();
	document.head.insertAdjacentHTML('beforeend', `<link rel="modulepreload" href="${IMPORTED}">`);
	document.body.insertAdjacentHTML(
		'beforeend',
		`<div class="${TERMINAL_CLASS}">
			<main id="${CONTENT_ID}" tabindex="-1"><p>page</p><section id="${SECTION_ID}"></section></main>
		</div>
		<img alt="" src="/media/logo.png">
		<script src="https://consent.cookiebot.com/uc.js"></script>
		<script type="module" src="${ENTRY}" async></script>`,
	);
	const find = <T extends Element>(selector: string, type: new () => T): T => {
		const element = document.querySelector(selector);
		if (!(element instanceof type)) {
			throw new Error(`the page has no ${selector}`);
		}
		return element;
	};
	return {
		...gate,
		section: find(`#${SECTION_ID}`, HTMLElement),
		entry: find('script[type="module"]', HTMLScriptElement),
		preload: find('link[rel="modulepreload"]', HTMLLinkElement),
		image: find('img', HTMLImageElement),
		classic: find('script:not([type])', HTMLScriptElement),
	};
}

/** What the visitor gets: the gate or the page, how the page is laid out, and where focus is. */
interface Shown {
	readonly gate: boolean;
	readonly layout: string | null;
	readonly introSeen: boolean;
	readonly focus: string | null;
	readonly failed: boolean;
	readonly ready: boolean;
}

function shown(): Shown {
	return {
		gate: document.documentElement.hasAttribute(GATE_ATTRIBUTE),
		layout: document.querySelector(`.${TERMINAL_CLASS}`)?.getAttribute(SCREENS_ATTRIBUTE) ?? null,
		introSeen: introSeen(document.cookie),
		focus: document.activeElement?.id || null,
		failed: queue().failed,
		ready: queue().ready,
	};
}

/** The gate, the application expected. */
const WAITING: Shown = {
	gate: true,
	layout: null,
	introSeen: false,
	focus: null,
	failed: false,
	ready: false,
};

/** The gate, the application found unable to take it over. */
const STRANDED: Shown = { ...WAITING, failed: true };

/**
 * The page shown by the inline script, as a skip shows it, laid out as a
 * document that scrolls, as without scripting.
 */
const PAGE: Shown = {
	gate: false,
	layout: 'scroll',
	introSeen: true,
	focus: CONTENT_ID,
	failed: true,
	ready: true,
};

/** Reports an uncaught error thrown by the code of `filename`, as a browser does. */
function throwFrom(filename: string): void {
	window.dispatchEvent(new ErrorEvent('error', { message: 'Uncaught Error', filename }));
}

/** Fires an `error` event at `element`, as a browser does when the resource fails to load. */
function failToLoad(element: HTMLElement): void {
	element.dispatchEvent(new Event('error'));
}

describe('GATE_SCRIPT when the application cannot take the gate over', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		runGateScript();
	});

	afterEach(() => {
		vi.useRealTimers();
		retireGateScript();
		document.head.querySelectorAll('link[rel="modulepreload"]').forEach((link) => {
			link.remove();
		});
		document.body.replaceChildren();
	});

	it('finds it when the client entry, or a module it imports, fails to load', () => {
		const { entry } = renderPage();
		expect(shown()).toEqual(WAITING);
		failToLoad(entry);
		expect(shown()).toEqual(STRANDED);
	});

	it('finds it when the code of the client entry or of a module it imports throws', () => {
		const { entry, preload } = renderPage();
		throwFrom(preload.href);
		expect(shown()).toEqual(STRANDED);
		retireGateScript();
		runGateScript();
		throwFrom(entry.src);
		expect(shown()).toEqual(STRANDED);
	});

	it('leaves the errors of other resources and of other scripts to the page', () => {
		const { image, classic } = renderPage();
		failToLoad(image);
		failToLoad(classic);
		throwFrom('https://consent.cookiebot.com/uc.js');
		throwFrom(window.location.href);
		throwFrom('');
		expect(shown()).toEqual(WAITING);
	});

	it(`finds it when the application has not taken over ${START_TIMEOUT_MS} ms after load`, () => {
		renderPage();
		vi.advanceTimersByTime(START_TIMEOUT_MS);
		expect(shown(), 'the delay starts at the load event').toEqual(WAITING);
		window.dispatchEvent(new Event('load'));
		vi.advanceTimersByTime(START_TIMEOUT_MS - 1);
		expect(shown()).toEqual(WAITING);
		vi.advanceTimersByTime(1);
		expect(shown()).toEqual(STRANDED);
	});

	it('leaves the gate to the application once it has taken over', () => {
		const { entry } = renderPage();
		window.dispatchEvent(new Event('load'));
		takeQueuedGateActions();
		vi.advanceTimersByTime(START_TIMEOUT_MS);
		failToLoad(entry);
		throwFrom(entry.src);
		expect(shown()).toEqual({ ...WAITING, ready: true });
	});

	it('shows the page for a connect or a skip recorded before', () => {
		for (const action of ['connect', 'skip'] as const) {
			const targets = renderPage();
			expect(click(targets[action]).recorded).toEqual([action]);
			failToLoad(targets.entry);
			expect(shown(), action).toEqual(PAGE);
			retireGateScript();
			runGateScript();
		}
	});

	it('keeps the gate for a sound choice recorded before, which plays nothing', () => {
		const { sound, entry } = renderPage();
		expect(click(sound).recorded).toEqual(['sound-off']);
		failToLoad(entry);
		expect(shown()).toEqual(STRANDED);
	});

	it('shows the page for each connect and skip, on a button and with Enter and Escape', () => {
		const plain = { repeat: false, defaultPrevented: false };
		const leave: Record<string, (targets: ReturnType<typeof renderPage>) => Handling> = {
			'a click on connect': ({ connectLabel }) => click(connectLabel),
			'a click on Skip intro': ({ skip }) => click(skip),
			'Escape on connect': ({ connect }) => pressKey(connect, { key: 'Escape', ...plain }),
			'Enter with no control focused': () => pressKey(document.body, { key: 'Enter', ...plain }),
		};
		for (const [way, act] of Object.entries(leave)) {
			const targets = renderPage();
			failToLoad(targets.entry);
			expect(shown(), way).toEqual(STRANDED);
			expect(act(targets), way).toMatchObject({ recorded: [], reachedTarget: false });
			expect(shown(), way).toEqual(PAGE);
			retireGateScript();
			runGateScript();
		}
	});

	it('shows the page at the target of its fragment, once laid out as a document', () => {
		for (const hash of ['', `#${SECTION_ID}`]) {
			window.location.hash = hash;
			const { section, skip, entry } = renderPage();
			const scrolls: Pick<Shown, 'gate' | 'layout'>[] = [];
			vi.spyOn(section, 'scrollIntoView').mockImplementation(() => {
				const { gate, layout } = shown();
				scrolls.push({ gate, layout });
			});
			failToLoad(entry);
			click(skip);
			expect(shown(), hash).toEqual(PAGE);
			expect(scrolls, hash).toEqual(hash === '' ? [] : [{ gate: false, layout: 'scroll' }]);
			retireGateScript();
			runGateScript();
		}
		window.location.hash = '';
	});

	it('leaves Enter on a control to the control, whose click then shows the page', () => {
		const { connect, entry } = renderPage();
		failToLoad(entry);
		expect(pressKey(connect, { key: 'Enter', repeat: false, defaultPrevented: false })).toEqual({
			recorded: [],
			cancelled: false,
			reachedTarget: true,
		});
		expect(shown()).toEqual(STRANDED);
		click(connect);
		expect(shown()).toEqual(PAGE);
	});

	it('leaves the sound toggle as it is, and every event to the page once it is shown', () => {
		const { connect, sound, link, entry } = renderPage();
		failToLoad(entry);
		expect(click(sound)).toEqual({
			recorded: ['sound-off'],
			cancelled: false,
			reachedTarget: false,
		});
		expect(shown()).toEqual(STRANDED);
		click(connect);
		expect(shown()).toEqual(PAGE);
		const untouched: Handling = { recorded: [], cancelled: false, reachedTarget: true };
		for (const key of ['Enter', 'Escape']) {
			expect(pressKey(document.body, { key, repeat: false, defaultPrevented: false })).toEqual(
				untouched,
			);
		}
		expect(pressKey(link, { key: 'Enter', repeat: true, defaultPrevented: false })).toEqual(
			untouched,
		);
		for (const target of [connect, sound, link]) {
			expect(click(target)).toEqual(untouched);
		}
	});
});

describe('GATE_STYLE', () => {
	afterEach(() => {
		document.head.replaceChildren();
		document.body.replaceChildren();
		document.documentElement.removeAttribute(GATE_ATTRIBUTE);
	});

	/**
	 * How the markup of the gate and the terminal under it are displayed with
	 * the rules alone, before the stylesheet.
	 */
	function shownWithRules(): { readonly gate: string; readonly pageHidden: boolean } {
		document.head.insertAdjacentHTML('beforeend', `<style>${GATE_STYLE}</style>`);
		document.body.insertAdjacentHTML(
			'beforeend',
			`<div class="${TERMINAL_CLASS}"><a href="#${CONTENT_ID}">Skip to content</a></div>
			<section class="${GATE_CLASS}"><button type="button" ${GATE_ACTION_ATTRIBUTE}="connect">Connect</button></section>`,
		);
		const gate = document.querySelector(`.${GATE_CLASS}`);
		const terminal = document.querySelector(`.${TERMINAL_CLASS}`);
		if (gate === null || terminal === null) {
			throw new Error('the gate or the terminal is missing');
		}
		return {
			gate: getComputedStyle(gate).display,
			pageHidden: getComputedStyle(terminal).visibility === 'hidden',
		};
	}

	it('hides the gate that does not show, and leaves the page as it is', () => {
		expect(shownWithRules()).toEqual({ gate: 'none', pageHidden: false });
	});

	it('leaves the gate that shows as it is, and hides the page under it', () => {
		document.documentElement.setAttribute(GATE_ATTRIBUTE, '');
		expect(shownWithRules()).toEqual({ gate: 'block', pageHidden: true });
	});
});

describe('takeQueuedGateActions', () => {
	it('finds nothing without the inline script', () => {
		Reflect.deleteProperty(window, 'jaGate');
		expect(takeQueuedGateActions()).toEqual({ action: null, soundEnabled: null });
	});
});
