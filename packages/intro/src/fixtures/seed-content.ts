/**
 * Intro content as seeded in Directus (see docs/content-model.md), used by
 * the tests and the harness. With these values phase 5 lasts 7280 ms and
 * the intro lasts 59 830 ms.
 */
import type { IntroContent } from '../types.ts';

export const SEED_CONTENT: IntroContent = {
	title: 'JONATHAN ABOUT',
	tracedNumber: '+33 1 83 64 45 80',
	diveDigitIndex: 10,
	timing: {
		phase1DurationMs: 2000,
		phase2DurationMs: 4800,
		phase3DurationMs: 3800,
		phase4DurationMs: 7050,
		phase6DurationMs: 24400,
		phase7DurationMs: 800,
		phase8DurationMs: 6700,
		phase9DurationMs: 1800,
		phase10DurationMs: 1200,
		phase3TrailFadeEndMs: 1200,
		phase3LettersInStartMs: 400,
		phase3LettersInEndMs: 1600,
		phase3LettersOutStartMs: 2800,
		cursorBlinkHalfPeriodMs: 333,
		phase6CutOffsetsMs: [5400, 7900, 10400, 15900, 18400, 19900],
		phase6FirstLockMs: 6900,
		phase6LastLockMs: 22400,
		phase8PeakMs: 2700,
		phase10TerminalFadeStartMs: 500,
		bootMessages: [
			{
				text: 'Call trans opt: received. 2-19-98 13:24:18 REC:Log>',
				charIntervalMs: 20,
				holdMs: 2400,
			},
			{ text: 'Trace program: running', charIntervalMs: 20, holdMs: 1500 },
			{ text: 'The Matrix has you...', charIntervalMs: 20, holdMs: 1500 },
		],
	},
};

/** Seed of the harness and of the reference screenshots. */
export const SEED_FIXTURE_SEED = 1999;
