/**
 * Why stored timing settings cannot make an intro, as data: the website logs
 * the English description, and the Studio's intro preview words it in the
 * Studio language from the same data.
 */

export type IntroPhaseId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

/** Cue offsets of the timing settings, each measured from the start of its phase. */
export type IntroOffsetSetting =
	| 'phase3TrailFadeEndMs'
	| 'phase3LettersInStartMs'
	| 'phase3LettersInEndMs'
	| 'phase3LettersOutStartMs'
	| 'phase6FirstLockMs'
	| 'phase6LastLockMs'
	| 'phase8PeakMs'
	| 'phase10TerminalFadeStartMs';

/** A value of the timing settings that a problem is about. */
export type IntroTimingValue =
	| { readonly kind: 'phase-duration'; readonly phase: IntroPhaseId }
	| { readonly kind: 'offset'; readonly setting: IntroOffsetSetting }
	/** A cut of phase 6, by its position in the list (0 for the first). */
	| { readonly kind: 'phase6-cut'; readonly index: number }
	| { readonly kind: 'cursor-blink-half-period' }
	/** A number of a boot message, by its position in the list (0 for the first). */
	| {
			readonly kind: 'boot-message';
			readonly index: number;
			readonly property: 'charIntervalMs' | 'holdMs';
	  };

export type IntroTimingProblem =
	/** A duration or an offset that is not a whole number of milliseconds of at least `minimumMs`. */
	| {
			readonly kind: 'not-whole-milliseconds';
			readonly value: IntroTimingValue;
			readonly received: number;
			readonly minimumMs: 0 | 1;
	  }
	/** An offset later than the end of its phase. */
	| {
			readonly kind: 'after-phase-end';
			readonly value: IntroTimingValue;
			readonly offsetMs: number;
			readonly phase: IntroPhaseId;
			readonly phaseDurationMs: number;
	  }
	/** Two values that must keep their order, `earlier` not after `later`. */
	| {
			readonly kind: 'out-of-order';
			readonly earlier: IntroTimingValue;
			readonly earlierMs: number;
			readonly later: IntroTimingValue;
			readonly laterMs: number;
	  };

const OFFSET_NAMES: Readonly<Record<IntroOffsetSetting, string>> = {
	phase3TrailFadeEndMs: 'Phase 3 trail fade end',
	phase3LettersInStartMs: 'Phase 3 letters-in start',
	phase3LettersInEndMs: 'Phase 3 letters-in end',
	phase3LettersOutStartMs: 'Phase 3 letters-out start',
	phase6FirstLockMs: 'Phase 6 first lock',
	phase6LastLockMs: 'Phase 6 last lock',
	phase8PeakMs: 'Phase 8 peak',
	phase10TerminalFadeStartMs: 'Phase 10 terminal fade start',
};

/** English name of a timing value, as the settings name it. */
export function introTimingValueName(value: IntroTimingValue): string {
	switch (value.kind) {
		case 'phase-duration':
			return `Phase ${value.phase} duration`;
		case 'offset':
			return OFFSET_NAMES[value.setting];
		case 'phase6-cut':
			return `Phase 6 cut ${value.index + 1}`;
		case 'cursor-blink-half-period':
			return 'Cursor blink half period';
		case 'boot-message':
			return `Boot message ${value.index + 1} ${
				value.property === 'charIntervalMs' ? 'character interval' : 'hold time'
			}`;
	}
}

/** English description of a timing problem, for logs and error messages. */
export function describeIntroTimingProblem(problem: IntroTimingProblem): string {
	switch (problem.kind) {
		case 'not-whole-milliseconds':
			return `${introTimingValueName(problem.value)} must be a ${
				problem.minimumMs === 0 ? 'non-negative' : 'positive'
			} integer, received ${problem.received}.`;
		case 'after-phase-end':
			return `${introTimingValueName(problem.value)} (${problem.offsetMs} ms) exceeds its phase duration (${problem.phaseDurationMs} ms).`;
		case 'out-of-order':
			return `${introTimingValueName(problem.earlier)} (${problem.earlierMs} ms) must not be after ${introTimingValueName(problem.later)} (${problem.laterMs} ms).`;
	}
}

/** Error raised when stored settings cannot produce a coherent timeline. */
export class IntroTimingError extends Error {
	override readonly name = 'IntroTimingError';
	readonly problem: IntroTimingProblem;

	constructor(problem: IntroTimingProblem) {
		super(describeIntroTimingProblem(problem));
		this.problem = problem;
	}
}
