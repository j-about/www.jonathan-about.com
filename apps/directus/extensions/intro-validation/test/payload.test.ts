import { describe, expect, it } from 'vitest';
import { introSettingsFailures } from '../src/payload.ts';

const MESSAGES = [
	{ text: 'Call trans opt: received.', char_interval_ms: 20, hold_ms: 2400 },
	{ text: 'Trace program: running', char_interval_ms: 20, hold_ms: 1500 },
];
const CUTS = [{ offset_ms: 5400 }, { offset_ms: 7900 }];

describe('introSettingsFailures', () => {
	it('accepts repeaters within their limits, and payloads without them', () => {
		expect(introSettingsFailures({ boot_messages: MESSAGES, phase6_cuts: CUTS })).toEqual([]);
		expect(introSettingsFailures({ title_text: 'NEO' })).toEqual([]);
		expect(introSettingsFailures({ boot_messages: null })).toEqual([]);
		expect(introSettingsFailures(null)).toEqual([]);
	});

	it('names the field, the position and the bound of the first faulty value', () => {
		const messages = [MESSAGES[0], { text: 'Trace', char_interval_ms: 5000, hold_ms: -50 }];
		expect(introSettingsFailures({ boot_messages: messages })).toEqual([
			{ field: 'boot_messages', path: [1, 'char_interval_ms'], type: 'lte', valid: 1000 },
		]);
	});

	it('reports each faulty repeater once', () => {
		expect(
			introSettingsFailures({
				boot_messages: [],
				phase6_cuts: [{ offset_ms: 7900 }, { offset_ms: 5400 }, { offset_ms: -1 }],
			}),
		).toEqual([
			{ field: 'boot_messages', path: [], type: 'nempty' },
			{ field: 'phase6_cuts', path: [1, 'offset_ms'], type: 'gte', valid: 7900 },
		]);
	});

	it('reads a repeater sent as a JSON string, as Directus stores it', () => {
		expect(
			introSettingsFailures({ phase6_cuts: JSON.stringify([{ offset_ms: 120_010 }]) }),
		).toEqual([{ field: 'phase6_cuts', path: [0, 'offset_ms'], type: 'lte', valid: 120_000 }]);
		expect(introSettingsFailures({ phase6_cuts: 'not json' })).toEqual([
			{ field: 'phase6_cuts', path: [], type: 'regex' },
		]);
	});

	it('reports a missing sub-field as required', () => {
		expect(
			introSettingsFailures({ boot_messages: [{ text: '', char_interval_ms: 20, hold_ms: 0 }] }),
		).toEqual([{ field: 'boot_messages', path: [0, 'text'], type: 'required' }]);
	});
});
