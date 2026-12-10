/**
 * Reading of the `intro_settings` form values the Studio injects as `values`:
 * the stored item merged with the edits not saved yet. The values come from
 * the Studio, outside the types of the extension, and an edited field can be
 * empty, so every field the timeline needs is checked before use.
 */
import type {
	IntroOffsetSetting,
	IntroPhaseId,
	IntroTimingContent,
} from '@jonathan-about/shared/intro';

/** Number fields of the intro timing, in the order of the form. */
export const TIMING_NUMBER_FIELDS = [
	'phase1_duration_ms',
	'phase2_duration_ms',
	'phase3_duration_ms',
	'phase3_trail_fade_end_ms',
	'phase3_letters_in_start_ms',
	'phase3_letters_in_end_ms',
	'phase3_letters_out_start_ms',
	'phase4_duration_ms',
	'cursor_blink_half_period_ms',
	'phase6_duration_ms',
	'phase6_first_lock_ms',
	'phase6_last_lock_ms',
	'phase7_duration_ms',
	'phase8_duration_ms',
	'phase8_peak_ms',
	'phase9_duration_ms',
	'phase10_duration_ms',
	'phase10_terminal_fade_start_ms',
] as const satisfies readonly (keyof IntroTimingContent)[];

export type TimingNumberField = (typeof TIMING_NUMBER_FIELDS)[number];

/** Fields of a boot message in the `boot_messages` repeater. */
export type BootMessageKey = 'text' | 'char_interval_ms' | 'hold_ms';

/** Form field of each cue offset of the timing settings. */
export const OFFSET_FIELDS: Readonly<Record<IntroOffsetSetting, TimingNumberField>> = {
	phase3TrailFadeEndMs: 'phase3_trail_fade_end_ms',
	phase3LettersInStartMs: 'phase3_letters_in_start_ms',
	phase3LettersInEndMs: 'phase3_letters_in_end_ms',
	phase3LettersOutStartMs: 'phase3_letters_out_start_ms',
	phase6FirstLockMs: 'phase6_first_lock_ms',
	phase6LastLockMs: 'phase6_last_lock_ms',
	phase8PeakMs: 'phase8_peak_ms',
	phase10TerminalFadeStartMs: 'phase10_terminal_fade_start_ms',
};

/** Form field that sets the duration of each phase: the boot messages for phase 5. */
export const PHASE_DURATION_FIELDS: Readonly<
	Record<IntroPhaseId, TimingNumberField | 'boot_messages'>
> = {
	1: 'phase1_duration_ms',
	2: 'phase2_duration_ms',
	3: 'phase3_duration_ms',
	4: 'phase4_duration_ms',
	5: 'boot_messages',
	6: 'phase6_duration_ms',
	7: 'phase7_duration_ms',
	8: 'phase8_duration_ms',
	9: 'phase9_duration_ms',
	10: 'phase10_duration_ms',
};

/** A value of the form that keeps the timeline from being computed. */
export type FormIssue =
	| {
			readonly kind: 'missing';
			readonly field: TimingNumberField | 'boot_messages' | 'phase6_cuts';
	  }
	| { readonly kind: 'no-boot-messages' }
	| { readonly kind: 'boot-message'; readonly index: number; readonly key: BootMessageKey }
	| { readonly kind: 'cut'; readonly index: number };

export type FormReading =
	| { readonly ok: true; readonly content: IntroTimingContent }
	| { readonly ok: false; readonly issues: readonly FormIssue[] };

type BootMessageContent = IntroTimingContent['boot_messages'][number];
type CutContent = IntroTimingContent['phase6_cuts'][number];

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNumber(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value);
}

/** Title typed in the form, trimmed, or `null` when the field is empty. */
export function titleTextOf(values: unknown): string | null {
	if (!isRecord(values) || typeof values.title_text !== 'string') {
		return null;
	}
	const title = values.title_text.trim();
	return title === '' ? null : title;
}

function readBootMessages(value: unknown, issues: FormIssue[]): BootMessageContent[] {
	if (!Array.isArray(value)) {
		issues.push({ kind: 'missing', field: 'boot_messages' });
		return [];
	}
	if (value.length === 0) {
		issues.push({ kind: 'no-boot-messages' });
		return [];
	}
	const messages: BootMessageContent[] = [];
	value.forEach((item: unknown, index) => {
		const message = isRecord(item) ? item : {};
		const { text, char_interval_ms: charInterval, hold_ms: hold } = message;
		if (typeof text !== 'string') {
			issues.push({ kind: 'boot-message', index, key: 'text' });
		}
		if (!isNumber(charInterval)) {
			issues.push({ kind: 'boot-message', index, key: 'char_interval_ms' });
		}
		if (!isNumber(hold)) {
			issues.push({ kind: 'boot-message', index, key: 'hold_ms' });
		}
		if (typeof text === 'string' && isNumber(charInterval) && isNumber(hold)) {
			messages.push({ text, char_interval_ms: charInterval, hold_ms: hold });
		}
	});
	return messages;
}

function readCuts(value: unknown, issues: FormIssue[]): CutContent[] {
	if (!Array.isArray(value)) {
		issues.push({ kind: 'missing', field: 'phase6_cuts' });
		return [];
	}
	const cuts: CutContent[] = [];
	value.forEach((item: unknown, index) => {
		const offset = isRecord(item) ? item.offset_ms : undefined;
		if (isNumber(offset)) {
			cuts.push({ offset_ms: offset });
		} else {
			issues.push({ kind: 'cut', index });
		}
	});
	return cuts;
}

/** Timing content of the form, or every value that is missing from it. */
export function readTimingForm(values: unknown): FormReading {
	const record = isRecord(values) ? values : {};
	const issues: FormIssue[] = [];
	const read = (field: TimingNumberField): number => {
		const value = record[field];
		if (isNumber(value)) {
			return value;
		}
		issues.push({ kind: 'missing', field });
		return 0;
	};
	const content: IntroTimingContent = {
		phase1_duration_ms: read('phase1_duration_ms'),
		phase2_duration_ms: read('phase2_duration_ms'),
		phase3_duration_ms: read('phase3_duration_ms'),
		phase3_trail_fade_end_ms: read('phase3_trail_fade_end_ms'),
		phase3_letters_in_start_ms: read('phase3_letters_in_start_ms'),
		phase3_letters_in_end_ms: read('phase3_letters_in_end_ms'),
		phase3_letters_out_start_ms: read('phase3_letters_out_start_ms'),
		phase4_duration_ms: read('phase4_duration_ms'),
		cursor_blink_half_period_ms: read('cursor_blink_half_period_ms'),
		boot_messages: readBootMessages(record.boot_messages, issues),
		phase6_duration_ms: read('phase6_duration_ms'),
		phase6_cuts: readCuts(record.phase6_cuts, issues),
		phase6_first_lock_ms: read('phase6_first_lock_ms'),
		phase6_last_lock_ms: read('phase6_last_lock_ms'),
		phase7_duration_ms: read('phase7_duration_ms'),
		phase8_duration_ms: read('phase8_duration_ms'),
		phase8_peak_ms: read('phase8_peak_ms'),
		phase9_duration_ms: read('phase9_duration_ms'),
		phase10_duration_ms: read('phase10_duration_ms'),
		phase10_terminal_fade_start_ms: read('phase10_terminal_fade_start_ms'),
	};
	return issues.length === 0 ? { ok: true, content } : { ok: false, issues };
}
