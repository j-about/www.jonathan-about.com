// @vitest-environment happy-dom

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
	GATE_ACTION_ATTRIBUTE,
	GATE_ATTRIBUTE,
	GATE_SCRIPT,
	type GateKeyEvent,
	type GateKeyResponse,
	gateKeyResponse,
	gateSoundAction,
	takeQueuedGateActions,
} from '../app/lib/gate.ts';

/** Runs the inline script of `<head>` as the browser does, in the document's global scope. */
function runGateScript(): void {
	new Function(GATE_SCRIPT)();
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

function queue(): { actions: string[]; ready: boolean } {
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
		document.documentElement.removeAttribute(GATE_ATTRIBUTE);
		document.body.replaceChildren();
		Reflect.deleteProperty(window, 'jaGate');
	});

	beforeEach(() => {
		queue().ready = false;
	});

	it('shows the gate before first paint', () => {
		expect(document.documentElement.hasAttribute(GATE_ATTRIBUTE)).toBe(true);
		expect(queue()).toEqual({ actions: [], ready: false });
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
		expect(queue()).toEqual({ actions: [], ready: true });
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
		// biome-ignore lint/suspicious/noDocumentCookie: the inline script reads `document.cookie`.
		document.cookie = 'ja_intro=; Path=/; Max-Age=0';
	});
});

describe('takeQueuedGateActions', () => {
	it('finds nothing without the inline script', () => {
		Reflect.deleteProperty(window, 'jaGate');
		expect(takeQueuedGateActions()).toEqual({ action: null, soundEnabled: null });
	});
});
