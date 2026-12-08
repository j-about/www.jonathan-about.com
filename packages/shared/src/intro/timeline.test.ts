import { describe, expect, it } from 'vitest';
import {
	computeIntroTimeline,
	countCharacters,
	cursorVisibleAt,
	IntroTimingError,
	type IntroTimingSettings,
	phase5DurationMs,
	positionAt,
} from './timeline.ts';

const REFERENCE: IntroTimingSettings = {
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
		{ text: 'abcde', charIntervalMs: 20, holdMs: 2400 },
		{ text: 'xyz', charIntervalMs: 20, holdMs: 1500 },
	],
};

describe('computeIntroTimeline', () => {
	it('chains the phases and derives phase 5 from its messages', () => {
		const timeline = computeIntroTimeline(REFERENCE);
		expect(timeline.phases.map((phase) => phase.startMs)).toEqual([
			0, 2000, 6800, 10600, 17650, 21710, 46110, 46910, 53610, 55410,
		]);
		expect(timeline.totalMs).toBe(56610);
		expect(phase5DurationMs(REFERENCE.bootMessages)).toBe(5 * 20 + 2400 + 3 * 20 + 1500);
	});

	it('places every message after the previous one', () => {
		const timeline = computeIntroTimeline(REFERENCE);
		expect(timeline.messages).toEqual([
			{
				index: 0,
				text: 'abcde',
				charIntervalMs: 20,
				startMs: 17650,
				typingEndMs: 17750,
				endMs: 20150,
			},
			{
				index: 1,
				text: 'xyz',
				charIntervalMs: 20,
				startMs: 20150,
				typingEndMs: 20210,
				endMs: 21710,
			},
		]);
	});

	it('turns cue offsets into absolute times', () => {
		const { cues } = computeIntroTimeline(REFERENCE);
		expect(cues.lettersInStartMs).toBe(7200);
		expect(cues.lettersInEndMs).toBe(8400);
		expect(cues.lettersOutStartMs).toBe(9600);
		expect(cues.lettersOutEndMs).toBe(10600);
		expect(cues.cutsMs[0]).toBe(21710 + 5400);
		expect(cues.tunnelPeakMs).toBe(46910 + 2700);
	});

	it('rejects an offset longer than its phase', () => {
		expect(() => computeIntroTimeline({ ...REFERENCE, phase8PeakMs: 9000 })).toThrow(
			IntroTimingError,
		);
	});

	it('rejects unordered cuts and negative durations', () => {
		expect(() => computeIntroTimeline({ ...REFERENCE, phase6CutOffsetsMs: [7900, 5400] })).toThrow(
			IntroTimingError,
		);
		expect(() => computeIntroTimeline({ ...REFERENCE, phase2DurationMs: -1 })).toThrow(
			IntroTimingError,
		);
	});
});

describe('positionAt', () => {
	it('finds the phase and the local time', () => {
		const timeline = computeIntroTimeline(REFERENCE);
		expect(positionAt(timeline, 0)).toEqual({ phase: 1, localMs: 0, done: false });
		expect(positionAt(timeline, 7000)).toEqual({ phase: 3, localMs: 200, done: false });
		expect(positionAt(timeline, 999_999)).toEqual({ phase: 10, localMs: 1200, done: true });
	});
});

describe('helpers', () => {
	it('counts code points rather than UTF-16 units', () => {
		expect(countCharacters('ｱｲ')).toBe(2);
		expect(countCharacters('𝟘𝟙')).toBe(2);
	});

	it('blinks the cursor with equal on and off times', () => {
		expect(cursorVisibleAt(1000, 1000, 333)).toBe(true);
		expect(cursorVisibleAt(1333, 1000, 333)).toBe(false);
		expect(cursorVisibleAt(1666, 1000, 333)).toBe(true);
	});
});
