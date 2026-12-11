// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { activatesAudio, soundController } from '../app/lib/sound.ts';

describe('activatesAudio', () => {
	it.each([
		['pointerdown', 'mouse', true],
		['pointerup', 'mouse', false],
		['pointerdown', 'touch', false],
		['pointerup', 'touch', true],
		['pointerdown', 'pen', false],
		['pointerup', 'pen', true],
	])('%s of a %s pointer: %s', (type, pointerType, activates) => {
		expect(activatesAudio({ type, pointerType })).toBe(activates);
	});
});

describe('soundController', () => {
	/** The engine's `unlock`, called by the controller's listeners. */
	let unlock: MockInstance<() => Promise<void>>;

	beforeEach(() => {
		unlock = vi.spyOn(soundController().engine, 'unlock').mockResolvedValue(undefined);
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	/** Presses and releases a pointer of `pointerType` on the page, as a click or a tap does. */
	function press(pointerType: string): void {
		for (const type of ['pointerdown', 'pointerup']) {
			document.body.dispatchEvent(new PointerEvent(type, { pointerType, bubbles: true }));
		}
	}

	it('unlocks the engine once per click, tap or pen press, at the event that activates the page', () => {
		document.body.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'mouse' }));
		expect(unlock, 'at the pointerdown of a mouse').toHaveBeenCalledOnce();
		document.body.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch' }));
		expect(unlock, 'not at the pointerdown of a tap').toHaveBeenCalledOnce();
		document.body.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch' }));
		expect(unlock, 'at the pointerup of a tap').toHaveBeenCalledTimes(2);
		unlock.mockClear();
		for (const pointerType of ['mouse', 'touch', 'pen']) {
			press(pointerType);
		}
		expect(unlock).toHaveBeenCalledTimes(3);
	});

	it('unlocks the engine on every key press', () => {
		document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
		expect(unlock).toHaveBeenCalledOnce();
	});
});
