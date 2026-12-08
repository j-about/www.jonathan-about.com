/**
 * Name of phase 3.
 *
 * From the start of phase 3, each letter cell shows a glyph left by the
 * rain. Between the letters-in cues, the letters flicker in one by one, in
 * random order: each letter toggles letter → glyph → letter, every toggle at
 * least `LETTER_FLICKER_MS / 2` after the previous one, and the last letter
 * is complete at the letters-in end cue. All letters hold, then drop out one
 * by one in another random order between the letters-out start cue and the
 * end of the phase.
 */
import type { IntroTimeline } from '@jonathan-about/shared/intro';
import { createRandom, hash32, hashUnit, shuffled } from '../random.ts';
import { rainGlyphFromHash } from './glyphs.ts';
import { progress, spreadTimes } from './math.ts';

/** Duration of the flicker of one letter: three toggles, half of this apart. */
export const LETTER_FLICKER_MS = 240;
/** Fade-in of the glyphs left at the letter positions, from the start of phase 3. */
export const RESIDUAL_FADE_IN_MS = 200;
/** Brightness of a glyph left at a letter position, relative to a letter. */
export const RESIDUAL_INTENSITY = 0.55;
/** Glyph change period of the glyphs left at the letter positions. */
const RESIDUAL_PERIOD_MS = 220;
/** Jitter of the letter cue times, as a fraction of their spacing. */
const CUE_JITTER = 0.3;
const SALT_IN = 0x6c696e;
const SALT_OUT = 0x6c6f7574;
const SALT_RESIDUAL = 7;

export interface TitlePlan {
	readonly seed: number;
	readonly count: number;
	readonly phaseStartMs: number;
	readonly flickerMs: number;
	/** Start of each letter's flicker. */
	readonly flickerStart: Float64Array;
	/** Time each letter is complete (end of its flicker). */
	readonly inTime: Float64Array;
	/** Time each letter drops out. */
	readonly outTime: Float64Array;
}

export function createTitlePlan(
	letterCount: number,
	timeline: IntroTimeline,
	seed: number,
): TitlePlan {
	const phase3 = timeline.phases[2];
	if (phase3 === undefined) {
		throw new RangeError('The timeline has no phase 3.');
	}
	const { lettersInStartMs, lettersInEndMs, lettersOutStartMs, lettersOutEndMs } = timeline.cues;
	const flickerMs = Math.min(LETTER_FLICKER_MS, lettersInEndMs - lettersInStartMs);
	const indexes = Array.from({ length: letterCount }, (_, index) => index);

	const inRandom = createRandom(hash32(seed, SALT_IN));
	const inOrder = shuffled(indexes, inRandom);
	const flickerTimes = spreadTimes(
		letterCount,
		lettersInStartMs,
		lettersInEndMs - flickerMs,
		CUE_JITTER,
		inRandom,
	);
	const outRandom = createRandom(hash32(seed, SALT_OUT));
	const outOrder = shuffled(indexes, outRandom);
	const outTimes = spreadTimes(
		letterCount,
		lettersOutStartMs,
		lettersOutEndMs,
		CUE_JITTER,
		outRandom,
	);

	const flickerStart = new Float64Array(letterCount);
	const inTime = new Float64Array(letterCount);
	const outTime = new Float64Array(letterCount);
	inOrder.forEach((letter, rank) => {
		const start = flickerTimes[rank] ?? lettersInStartMs;
		flickerStart[letter] = start;
		inTime[letter] = start + flickerMs;
	});
	outOrder.forEach((letter, rank) => {
		outTime[letter] = outTimes[rank] ?? lettersOutEndMs;
	});
	return {
		seed,
		count: letterCount,
		phaseStartMs: phase3.startMs,
		flickerMs,
		flickerStart,
		inTime,
		outTime,
	};
}

export const LETTER_HIDDEN = 0;
export const LETTER_RESIDUAL = 1;
export const LETTER_SHOWN = 2;
export type LetterState = typeof LETTER_HIDDEN | typeof LETTER_RESIDUAL | typeof LETTER_SHOWN;

/** What the cell of `letter` shows at `timeMs`. */
export function letterStateAt(plan: TitlePlan, letter: number, timeMs: number): LetterState {
	const out = plan.outTime[letter] ?? 0;
	if (timeMs < plan.phaseStartMs || timeMs >= out) {
		return LETTER_HIDDEN;
	}
	const start = plan.flickerStart[letter] ?? 0;
	if (timeMs < start) {
		return LETTER_RESIDUAL;
	}
	const elapsed = timeMs - start;
	if (elapsed < plan.flickerMs / 2) {
		return LETTER_SHOWN;
	}
	if (elapsed < plan.flickerMs) {
		return LETTER_RESIDUAL;
	}
	return LETTER_SHOWN;
}

/** Times at which the cell of `letter` changes between glyph, letter and nothing. */
export function letterToggleTimes(plan: TitlePlan, letter: number): number[] {
	const start = plan.flickerStart[letter] ?? 0;
	return [
		plan.phaseStartMs,
		start,
		start + plan.flickerMs / 2,
		start + plan.flickerMs,
		plan.outTime[letter] ?? 0,
	];
}

/** Brightness of the glyph left at a letter position (fades in at the start of phase 3). */
export function residualIntensity(plan: TitlePlan, timeMs: number): number {
	return (
		RESIDUAL_INTENSITY *
		progress(plan.phaseStartMs, plan.phaseStartMs + RESIDUAL_FADE_IN_MS, timeMs)
	);
}

/** Rain glyph shown at a letter position before the letter. */
export function residualGlyph(plan: TitlePlan, letter: number, timeMs: number): number {
	const phase = hashUnit(plan.seed, letter, SALT_RESIDUAL) * RESIDUAL_PERIOD_MS;
	const epoch = Math.floor((timeMs + phase) / RESIDUAL_PERIOD_MS);
	return rainGlyphFromHash(hash32(plan.seed, letter, epoch, SALT_RESIDUAL));
}
