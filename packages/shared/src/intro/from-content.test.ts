import { describe, expect, it } from 'vitest';
import { type IntroTimingContent, introTimingFromContent } from './from-content.ts';
import { computeIntroTimeline } from './timeline.ts';

const content: IntroTimingContent = {
	phase1_duration_ms: 2000,
	phase2_duration_ms: 4800,
	phase3_duration_ms: 3800,
	phase3_trail_fade_end_ms: 1200,
	phase3_letters_in_start_ms: 400,
	phase3_letters_in_end_ms: 1600,
	phase3_letters_out_start_ms: 2800,
	phase4_duration_ms: 7050,
	cursor_blink_half_period_ms: 333,
	boot_messages: [
		{ text: 'Booting', char_interval_ms: 20, hold_ms: 2400 },
		{ text: 'Online', char_interval_ms: 25, hold_ms: 1500 },
	],
	phase6_duration_ms: 24_400,
	phase6_cuts: [{ offset_ms: 5400 }, { offset_ms: 7900 }],
	phase6_first_lock_ms: 6900,
	phase6_last_lock_ms: 22_400,
	phase7_duration_ms: 800,
	phase8_duration_ms: 6700,
	phase8_peak_ms: 2700,
	phase9_duration_ms: 1800,
	phase10_duration_ms: 1200,
	phase10_terminal_fade_start_ms: 500,
};

describe('introTimingFromContent', () => {
	it('maps every stored field to its timing setting', () => {
		expect(introTimingFromContent(content)).toEqual({
			phase1DurationMs: 2000,
			phase2DurationMs: 4800,
			phase3DurationMs: 3800,
			phase4DurationMs: 7050,
			phase6DurationMs: 24_400,
			phase7DurationMs: 800,
			phase8DurationMs: 6700,
			phase9DurationMs: 1800,
			phase10DurationMs: 1200,
			phase3TrailFadeEndMs: 1200,
			phase3LettersInStartMs: 400,
			phase3LettersInEndMs: 1600,
			phase3LettersOutStartMs: 2800,
			cursorBlinkHalfPeriodMs: 333,
			phase6CutOffsetsMs: [5400, 7900],
			phase6FirstLockMs: 6900,
			phase6LastLockMs: 22_400,
			phase8PeakMs: 2700,
			phase10TerminalFadeStartMs: 500,
			bootMessages: [
				{ text: 'Booting', charIntervalMs: 20, holdMs: 2400 },
				{ text: 'Online', charIntervalMs: 25, holdMs: 1500 },
			],
		});
	});

	it('produces settings the timeline accepts', () => {
		const timeline = computeIntroTimeline(introTimingFromContent(content));
		const phase5 = 7 * 20 + 2400 + 6 * 25 + 1500;
		expect(timeline.totalMs).toBe(
			2000 + 4800 + 3800 + 7050 + phase5 + 24_400 + 800 + 6700 + 1800 + 1200,
		);
	});
});
