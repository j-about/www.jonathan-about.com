/**
 * Conversion of the `intro_settings` singleton, as Directus stores it, into
 * the timing settings the timeline is computed from.
 */

import type { IntroSettings } from '../generated/content.ts';
import type { IntroTimingSettings } from './timeline.ts';

/** Fields of `intro_settings` that define the timing of the intro. */
export type IntroTimingContent = Pick<
	IntroSettings,
	| 'phase1_duration_ms'
	| 'phase2_duration_ms'
	| 'phase3_duration_ms'
	| 'phase3_trail_fade_end_ms'
	| 'phase3_letters_in_start_ms'
	| 'phase3_letters_in_end_ms'
	| 'phase3_letters_out_start_ms'
	| 'phase4_duration_ms'
	| 'cursor_blink_half_period_ms'
	| 'boot_messages'
	| 'phase6_duration_ms'
	| 'phase6_cuts'
	| 'phase6_first_lock_ms'
	| 'phase6_last_lock_ms'
	| 'phase7_duration_ms'
	| 'phase8_duration_ms'
	| 'phase8_peak_ms'
	| 'phase9_duration_ms'
	| 'phase10_duration_ms'
	| 'phase10_terminal_fade_start_ms'
>;

export function introTimingFromContent(content: IntroTimingContent): IntroTimingSettings {
	return {
		phase1DurationMs: content.phase1_duration_ms,
		phase2DurationMs: content.phase2_duration_ms,
		phase3DurationMs: content.phase3_duration_ms,
		phase4DurationMs: content.phase4_duration_ms,
		phase6DurationMs: content.phase6_duration_ms,
		phase7DurationMs: content.phase7_duration_ms,
		phase8DurationMs: content.phase8_duration_ms,
		phase9DurationMs: content.phase9_duration_ms,
		phase10DurationMs: content.phase10_duration_ms,
		phase3TrailFadeEndMs: content.phase3_trail_fade_end_ms,
		phase3LettersInStartMs: content.phase3_letters_in_start_ms,
		phase3LettersInEndMs: content.phase3_letters_in_end_ms,
		phase3LettersOutStartMs: content.phase3_letters_out_start_ms,
		cursorBlinkHalfPeriodMs: content.cursor_blink_half_period_ms,
		phase6CutOffsetsMs: content.phase6_cuts.map((cut) => cut.offset_ms),
		phase6FirstLockMs: content.phase6_first_lock_ms,
		phase6LastLockMs: content.phase6_last_lock_ms,
		phase8PeakMs: content.phase8_peak_ms,
		phase10TerminalFadeStartMs: content.phase10_terminal_fade_start_ms,
		bootMessages: content.boot_messages.map((message) => ({
			text: message.text,
			charIntervalMs: message.char_interval_ms,
			holdMs: message.hold_ms,
		})),
	};
}
