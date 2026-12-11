/**
 * The page's sound engine (`@jonathan-about/sound`) and the listeners around
 * it, created once per page load in the browser and kept across client-side
 * navigation, so the audio context and the hum survive page changes.
 *
 * - Any click, tap or key press unlocks audio, and so do connecting and
 *   skipping (`app/lib/experience.tsx`); nothing plays before the first one.
 *   A press of a pointer unlocks it at the event that carries the browser's
 *   user activation (`activatesAudio`). Browsers do not count Escape as an
 *   activation: when it is the first interaction, audio starts with the next
 *   click, tap or key press that the browser counts as one (docs/sound.md,
 *   "Autoplay").
 * - Audio is suspended while the tab is hidden.
 * - With reduced motion, the engine plays the thump and the hum only.
 * - The on/off preference is stored under `ja:sound` (on by default) and
 *   restored on the next visit.
 */

import {
	createSoundEngine,
	getLocalStorage,
	isSoundEnabled,
	readSoundPreference,
	type SoundEngine,
	toSoundPreference,
	writeSoundPreference,
} from '@jonathan-about/sound';

export interface SoundController {
	readonly engine: SoundEngine;
	/** Whether sound is on, as the visitor chose it. */
	isEnabled(): boolean;
	/** Switches sound on or off and stores the choice. */
	setEnabled(enabled: boolean): void;
	/** Calls `listener` whenever `isEnabled()` changes. */
	subscribe(listener: () => void): () => void;
}

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/** Whether the visitor asks for reduced motion; false outside the browser. */
export function prefersReducedMotion(): boolean {
	return typeof window !== 'undefined' && window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

/**
 * Whether `event` is the event of a pointer press that carries the browser's
 * user activation, during which a page may start audio. HTML's
 * activation-triggering input events include `pointerdown` for a mouse and
 * `pointerup` for any other pointer: a tap or a pen press activates the page
 * once it is released, as Chromium, Firefox and WebKit do for a tap.
 */
export function activatesAudio(event: Pick<PointerEvent, 'type' | 'pointerType'>): boolean {
	return event.pointerType === 'mouse' ? event.type === 'pointerdown' : event.type === 'pointerup';
}

let controller: SoundController | null = null;

function createController(): SoundController {
	const storage = getLocalStorage();
	const motion = window.matchMedia(REDUCED_MOTION_QUERY);
	const engine = createSoundEngine({
		enabled: isSoundEnabled(readSoundPreference(storage)),
		reducedMotion: motion.matches,
	});
	const listeners = new Set<() => void>();

	const unlock = (): void => {
		void engine.unlock();
	};
	const unlockOnPress = (event: PointerEvent): void => {
		if (activatesAudio(event)) {
			unlock();
		}
	};
	document.addEventListener('pointerdown', unlockOnPress, { capture: true });
	document.addEventListener('pointerup', unlockOnPress, { capture: true });
	document.addEventListener('keydown', unlock, { capture: true });
	document.addEventListener('visibilitychange', () => {
		engine.setSuspended(document.hidden);
	});
	motion.addEventListener('change', (event) => {
		engine.setReducedMotion(event.matches);
	});
	engine.setSuspended(document.hidden);

	return {
		engine,
		isEnabled: () => engine.enabled,
		setEnabled(enabled: boolean): void {
			if (enabled === engine.enabled) {
				return;
			}
			engine.setEnabled(enabled);
			writeSoundPreference(storage, toSoundPreference(enabled));
			for (const listener of listeners) {
				listener();
			}
		},
		subscribe(listener: () => void): () => void {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
	};
}

/** The page's sound controller, created on first use; browser only. */
export function soundController(): SoundController {
	controller ??= createController();
	return controller;
}
