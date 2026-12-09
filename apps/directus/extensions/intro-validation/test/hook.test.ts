import { describe, expect, it } from 'vitest';
import { failedValidationMessage } from '../src/failed-validation.ts';
import { checkIntroSettings, registerIntroValidation } from '../src/hook.ts';

const INVALID = { boot_messages: [{ text: 'Trace', char_interval_ms: 20, hold_ms: -50 }] };

function thrown(run: () => unknown): unknown {
	try {
		run();
	} catch (error) {
		return error;
	}
	throw new Error('Nothing was thrown.');
}

describe('intro-validation hook', () => {
	it('checks the creates and updates of intro_settings, and nothing else', () => {
		const registered: string[] = [];
		registerIntroValidation((event, handler) => {
			registered.push(event);
			expect(handler).toBe(checkIntroSettings);
		});
		expect(registered).toEqual(['intro_settings.items.create', 'intro_settings.items.update']);
	});

	it('returns a valid payload unchanged', () => {
		const payload = { phase6_cuts: [{ offset_ms: 5400 }], title_text: null };
		expect(checkIntroSettings(payload)).toBe(payload);
	});

	it('throws errors in the form of Directus validation errors', () => {
		const error = thrown(() => checkIntroSettings(INVALID));
		expect(Array.isArray(error)).toBe(true);
		const [first] = Array.isArray(error) ? error : [];
		expect(first).toBeInstanceOf(Error);
		expect(first).toMatchObject({
			name: 'DirectusError',
			code: 'FAILED_VALIDATION',
			status: 400,
			extensions: { field: 'boot_messages', path: [0, 'hold_ms'], type: 'gte', valid: 0 },
			message:
				'Validation failed for field "boot_messages" at "0.hold_ms". Value has to be greater than or equal to "0".',
		});
	});

	it('words the message of a list without a position as Directus does', () => {
		expect(failedValidationMessage({ field: 'boot_messages', path: [], type: 'nempty' })).toBe(
			`Validation failed for field "boot_messages". Value can't be empty.`,
		);
	});
});
