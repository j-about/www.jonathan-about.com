/**
 * Shape of `window.introHarness`, shared by the harness page and the
 * end-to-end tests that drive it.
 */
import type { IntroPhaseId } from '@jonathan-about/shared/intro';
import type { IntroRenderer } from '../src/types.ts';

export interface SoundCall {
	readonly name: string;
	readonly value: number;
	/** Page time of the call. */
	readonly timeMs: number;
}

export interface PhaseChange {
	readonly phase: IntroPhaseId;
	/** Page time since the start, when the change was reported. */
	readonly timeMs: number;
}

export interface FrameRecord {
	readonly count: number;
	/** Intro time of each frame. */
	readonly times: number[];
	readonly phases: number[];
	/** Time spent composing and submitting each frame. */
	readonly work: number[];
	/** Time since the previous frame (0 for the first one). */
	readonly intervals: number[];
}

export interface CaptureResult {
	readonly areaCount: number;
	readonly times: number[];
	readonly phases: number[];
	/** Mean luminance of every area, frame after frame. */
	readonly means: number[];
}

/** Page times of the last start. */
export interface StartTimes {
	/** Just before the engine was created, once the faces of the page were loaded. */
	readonly creating: number;
	/** Just after the engine was created, when its preparation starts. */
	readonly created: number;
	/** When `IntroEngine.ready` resolved, or `NaN` until then. */
	readonly ready: number;
}

export interface IntroHarness {
	started: boolean;
	ready: boolean;
	completed: boolean;
	/** Page times of the last start, or `null` before the engine is created. */
	startTimes: StartTimes | null;
	/** Renderer in use, which changes from WebGL to Canvas 2D when the WebGL context is lost. */
	readonly renderer: IntroRenderer | null;
	readonly phases: PhaseChange[];
	readonly sound: SoundCall[];
	/** Starts (or restarts) the intro; resolves with `IntroEngine.ready`. */
	start(): Promise<void>;
	skip(): void;
	drawNow(): void;
	/** Sets the time of the manual clock (`clock=manual`). */
	setTime(timeMs: number): void;
	/**
	 * Draws the frames from `fromMs` to `toMs` every `stepMs` on the manual
	 * clock and measures the mean luminance of every flash area.
	 */
	captureSeries(fromMs: number, toMs: number, stepMs: number, stride: number): CaptureResult;
	/** Frames recorded with `perf`. */
	frames(): FrameRecord;
}

declare global {
	interface Window {
		introHarness: IntroHarness;
	}
}
