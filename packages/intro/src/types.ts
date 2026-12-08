/**
 * Public contract of the intro engine.
 *
 * The website owns the gate, the sound preference and the lifetime of the
 * sound engine; it loads this package at idle priority and starts the intro
 * when the visitor connects.
 */
import type { IntroPhaseId, IntroTimingSettings } from '@jonathan-about/shared/intro';
import type { SoundEngine } from '@jonathan-about/sound';

/** Texts and timings of the intro, resolved by the website from Directus content. */
export interface IntroContent {
	/** Name shown in phase 3, already in capitals (for example `JONATHAN ABOUT`). */
	readonly title: string;
	/** Traced number of phase 6 as displayed (for example `+33 1 83 64 45 80`). */
	readonly tracedNumber: string;
	/** Zero-based index of the dive digit among the digits of `tracedNumber`. */
	readonly diveDigitIndex: number;
	readonly timing: IntroTimingSettings;
}

/** Monotonic time source in milliseconds; defaults to `performance.now()`. */
export type IntroClock = () => number;

export type IntroRenderer = 'webgl' | 'canvas2d' | 'reduced-motion';

export interface IntroOptions {
	/** Empty element covering the viewport; the engine renders inside it and empties it on destroy. */
	readonly container: HTMLElement;
	readonly content: IntroContent;
	/** Plays the 3-second still version instead of the animated sequence. */
	readonly reducedMotion: boolean;
	/** Sound engine shared with the website, or `null` when sound is unavailable. */
	readonly sound: SoundEngine | null;
	/** Seed of every random choice, so that a given seed always renders the same frames. */
	readonly seed?: number;
	readonly clock?: IntroClock;
	/** Forces a renderer; by default WebGL is used when available, Canvas 2D otherwise. */
	readonly renderer?: IntroRenderer;
	/** Shows the frame-rate overlay (`?fps`). */
	readonly showFps?: boolean;
	readonly onPhaseChange?: (phase: IntroPhaseId) => void;
	/** Called once, after the last frame, when the container can be removed. */
	readonly onComplete: () => void;
}

export interface IntroController {
	/** Ends the intro immediately and calls `onComplete`. */
	skip(): void;
	/** Stops rendering and releases every resource without calling `onComplete`. */
	destroy(): void;
	readonly renderer: IntroRenderer;
}
