/**
 * Interface the harness page exposes on `window.soundHarness`, used by the
 * browser tests to inspect the live engine and to render voices offline.
 */

/** Voices the harness can render with an OfflineAudioContext through the master chain. */
export type OfflineVoice = 'hum' | 'power-on' | 'crackle' | 'ticks' | 'mix' | 'sine';

export interface RenderRequest {
	readonly voice: OfflineVoice;
	readonly seconds: number;
	readonly sampleRate: number;
	/** Seed of the noise textures and tick variations. */
	readonly seed: number;
	/** Frequency of the `sine` calibration tone. */
	readonly frequencyHz?: number;
	/** Peak level of the `sine` calibration tone, in dBFS. */
	readonly levelDbfs?: number;
}

export interface Rendering {
	readonly sampleRate: number;
	readonly samples: readonly number[];
}

export interface SoundHarnessApi {
	/** State of the live AudioContext, or `none` before it exists. */
	contextState(): string;
	/** Errors reported by the engine, as `code: message`. */
	errors(): readonly string[];
	/** Renders one voice offline, with the same builders and master chain as the engine. */
	render(request: RenderRequest): Promise<Rendering>;
}

declare global {
	interface Window {
		soundHarness?: SoundHarnessApi;
	}
}
