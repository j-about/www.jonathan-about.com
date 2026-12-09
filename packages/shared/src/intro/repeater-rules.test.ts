import { describe, expect, it } from 'vitest';
import { bootMessagesProblems, phase6CutsProblems } from './repeater-rules.ts';

const MESSAGE = { text: 'Trace program: running', char_interval_ms: 20, hold_ms: 1500 };

describe('bootMessagesProblems', () => {
	it('accepts messages within their bounds, the bounds included', () => {
		expect(
			bootMessagesProblems([
				MESSAGE,
				{ text: 'x'.repeat(60), char_interval_ms: 0, hold_ms: 0 },
				{ text: '🙂'.repeat(60), char_interval_ms: 1000, hold_ms: 60_000 },
			]),
		).toEqual([]);
	});

	it('requires at least one message', () => {
		expect(bootMessagesProblems([])).toEqual([{ path: [], rule: 'empty' }]);
	});

	it('reports each value outside its bounds with its position and the bound', () => {
		expect(
			bootMessagesProblems([
				MESSAGE,
				{ text: 'x'.repeat(61), char_interval_ms: 5000, hold_ms: -50 },
			]),
		).toEqual([
			{ path: [1, 'text'], rule: 'above', limit: 60 },
			{ path: [1, 'char_interval_ms'], rule: 'above', limit: 1000 },
			{ path: [1, 'hold_ms'], rule: 'below', limit: 0 },
		]);
	});

	it('reports missing values and values of the wrong kind', () => {
		expect(
			bootMessagesProblems([
				{ text: '', char_interval_ms: 20.5, hold_ms: '1500' },
				{ char_interval_ms: null },
				'text',
			]),
		).toEqual([
			{ path: [0, 'text'], rule: 'missing' },
			{ path: [0, 'char_interval_ms'], rule: 'format' },
			{ path: [0, 'hold_ms'], rule: 'format' },
			{ path: [1, 'text'], rule: 'missing' },
			{ path: [1, 'char_interval_ms'], rule: 'missing' },
			{ path: [1, 'hold_ms'], rule: 'missing' },
			{ path: [2], rule: 'format' },
		]);
	});

	it('rejects a value that is not a list', () => {
		expect(bootMessagesProblems({ text: 'x' })).toEqual([{ path: [], rule: 'format' }]);
	});
});

describe('phase6CutsProblems', () => {
	it('accepts no cut, equal cuts and cuts at the bounds', () => {
		expect(phase6CutsProblems([])).toEqual([]);
		expect(
			phase6CutsProblems([{ offset_ms: 0 }, { offset_ms: 0 }, { offset_ms: 120_000 }]),
		).toEqual([]);
	});

	it('reports offsets outside their bounds', () => {
		expect(phase6CutsProblems([{ offset_ms: -10 }, { offset_ms: 120_010 }])).toEqual([
			{ path: [0, 'offset_ms'], rule: 'below', limit: 0 },
			{ path: [1, 'offset_ms'], rule: 'above', limit: 120_000 },
		]);
	});

	it('reports an offset before the previous one, with that offset as the bound', () => {
		expect(
			phase6CutsProblems([{ offset_ms: 5400 }, { offset_ms: 7900 }, { offset_ms: 7000 }]),
		).toEqual([{ path: [2, 'offset_ms'], rule: 'below', limit: 7900 }]);
	});

	it('reports missing offsets and items of the wrong kind', () => {
		expect(phase6CutsProblems([{}, 5400, { offset_ms: 1.5 }])).toEqual([
			{ path: [0, 'offset_ms'], rule: 'missing' },
			{ path: [1], rule: 'format' },
			{ path: [2, 'offset_ms'], rule: 'format' },
		]);
		expect(phase6CutsProblems(null)).toEqual([{ path: [], rule: 'format' }]);
	});
});
