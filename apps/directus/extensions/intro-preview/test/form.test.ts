import { describe, expect, it } from 'vitest';
import { readTimingForm, TIMING_NUMBER_FIELDS, titleTextOf } from '../src/form.ts';
import { seededIntroValues } from './seed.ts';

describe('readTimingForm', () => {
	it('reads every timing value of the seeded form', () => {
		const values = seededIntroValues();
		const reading = readTimingForm(values);
		expect(reading.ok).toBe(true);
		if (!reading.ok) {
			return;
		}
		for (const field of TIMING_NUMBER_FIELDS) {
			expect(reading.content[field]).toBe(values[field]);
		}
		expect(reading.content.boot_messages).toEqual(values.boot_messages);
		expect(reading.content.phase6_cuts).toEqual(values.phase6_cuts);
	});

	it('lists every emptied field, in the order of the form', () => {
		const values = seededIntroValues();
		values.phase8_peak_ms = null;
		values.phase3_duration_ms = undefined;
		values.boot_messages = null;
		expect(readTimingForm(values)).toEqual({
			ok: false,
			issues: [
				{ kind: 'missing', field: 'phase3_duration_ms' },
				{ kind: 'missing', field: 'boot_messages' },
				{ kind: 'missing', field: 'phase8_peak_ms' },
			],
		});
	});

	it('names the empty value of a boot message being written', () => {
		const values = seededIntroValues();
		values.boot_messages = [
			{ text: 'Wake up', char_interval_ms: 20, hold_ms: 1500 },
			{ text: 'Knock knock', char_interval_ms: 20 },
			null,
		];
		const reading = readTimingForm(values);
		expect(reading).toEqual({
			ok: false,
			issues: [
				{ kind: 'boot-message', index: 1, key: 'hold_ms' },
				{ kind: 'boot-message', index: 2, key: 'text' },
				{ kind: 'boot-message', index: 2, key: 'char_interval_ms' },
				{ kind: 'boot-message', index: 2, key: 'hold_ms' },
			],
		});
	});

	it('asks for at least one boot message', () => {
		const values = seededIntroValues();
		values.boot_messages = [];
		expect(readTimingForm(values)).toEqual({ ok: false, issues: [{ kind: 'no-boot-messages' }] });
	});

	it('names a phase 6 cut without offset', () => {
		const values = seededIntroValues();
		values.phase6_cuts = [{ offset_ms: 100 }, { offset_ms: null }];
		expect(readTimingForm(values)).toEqual({ ok: false, issues: [{ kind: 'cut', index: 1 }] });
	});

	it('treats a value that is not a number as missing', () => {
		const values = seededIntroValues();
		values.phase1_duration_ms = '2000';
		expect(readTimingForm(values)).toEqual({
			ok: false,
			issues: [{ kind: 'missing', field: 'phase1_duration_ms' }],
		});
	});

	it('reports every field when the form gives no values', () => {
		const reading = readTimingForm(undefined);
		expect(reading.ok).toBe(false);
		expect(reading.ok ? [] : reading.issues).toHaveLength(TIMING_NUMBER_FIELDS.length + 2);
	});
});

describe('titleTextOf', () => {
	it.each([
		[{ title_text: 'NEO' }, 'NEO'],
		[{ title_text: '  Mr Anderson  ' }, 'Mr Anderson'],
		[{ title_text: '   ' }, null],
		[{ title_text: null }, null],
		[{}, null],
		[undefined, null],
	])('reads %j as %j', (values, title) => {
		expect(titleTextOf(values)).toBe(title);
	});
});
