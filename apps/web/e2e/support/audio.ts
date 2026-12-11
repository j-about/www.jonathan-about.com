/**
 * Helpers for the page's audio and visibility.
 */

import type { Page } from '@playwright/test';

/**
 * An oscillator the page has started: its type, its frequency when started,
 * and the first frequency scheduled with `setValueAtTime` before it started.
 */
export interface StartedOscillator {
	readonly type: OscillatorType;
	readonly frequency: number;
	readonly scheduledFrequency: number | null;
}

/** What the page has done with one of its audio contexts. */
interface RecordedAudioContext {
	readonly context: AudioContext;
	readonly oscillators: StartedOscillator[];
}

declare global {
	interface Window {
		/** Every AudioContext the page has created, with the oscillators started on it. */
		audioContexts?: RecordedAudioContext[];
	}
}

/**
 * Frequency of the sine that shimmers over the hum (`docs/sound.md`, Hum),
 * set before it starts; the oscillators of the other voices start at the
 * default frequency and follow automation.
 */
const HUM_SHIMMER_HZ = 100.4;

/**
 * Frequency at which the sweep of the power-on thump starts (`docs/sound.md`,
 * Power-on), scheduled before the thump starts.
 */
const THUMP_START_HZ = 95;

/** Records the audio contexts the page creates and the oscillators started on each. */
export async function recordAudioContexts(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const contexts: RecordedAudioContext[] = [];
		window.audioContexts = contexts;
		const NativeAudioContext = window.AudioContext;
		window.AudioContext = class extends NativeAudioContext {
			constructor(options?: AudioContextOptions) {
				super(options);
				const oscillators: StartedOscillator[] = [];
				contexts.push({ context: this, oscillators });
				const createOscillator = this.createOscillator.bind(this);
				this.createOscillator = (): OscillatorNode => {
					const oscillator = createOscillator();
					const frequency = oscillator.frequency;
					let scheduledFrequency: number | null = null;
					const setValueAtTime = frequency.setValueAtTime.bind(frequency);
					frequency.setValueAtTime = (value: number, startTime: number): AudioParam => {
						scheduledFrequency ??= value;
						return setValueAtTime(value, startTime);
					};
					const start = oscillator.start.bind(oscillator);
					oscillator.start = (when?: number): void => {
						oscillators.push({
							type: oscillator.type,
							frequency: frequency.value,
							scheduledFrequency,
						});
						start(when);
					};
					return oscillator;
				};
			}
		};
	});
}

export async function audioStates(page: Page): Promise<readonly string[]> {
	return page.evaluate(() => (window.audioContexts ?? []).map(({ context }) => context.state));
}

/** State of each audio context of the page, and whether the hum has started on it. */
export async function audioWithHum(
	page: Page,
): Promise<readonly { readonly state: string; readonly hum: boolean }[]> {
	return page.evaluate(
		(shimmer) =>
			(window.audioContexts ?? []).map(({ context, oscillators }) => ({
				state: context.state,
				hum: oscillators.some(
					({ type, frequency }) => type === 'sine' && Math.abs(frequency - shimmer) < 0.01,
				),
			})),
		HUM_SHIMMER_HZ,
	);
}

/** State of each audio context of the page, and how many power-on thumps it has played. */
export async function audioWithThumps(
	page: Page,
): Promise<readonly { readonly state: string; readonly thumps: number }[]> {
	return page.evaluate(
		(thumpStart) =>
			(window.audioContexts ?? []).map(({ context, oscillators }) => ({
				state: context.state,
				thumps: oscillators.filter(
					({ type, scheduledFrequency }) => type === 'sine' && scheduledFrequency === thumpStart,
				).length,
			})),
		THUMP_START_HZ,
	);
}

/** Makes the document report `hidden` and fires `visibilitychange`. */
export async function setHidden(page: Page, hidden: boolean): Promise<void> {
	await page.evaluate((value) => {
		Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
		Object.defineProperty(document, 'visibilityState', {
			configurable: true,
			get: () => (value ? 'hidden' : 'visible'),
		});
		document.dispatchEvent(new Event('visibilitychange'));
	}, hidden);
}
