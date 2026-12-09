import { describe, expect, it } from 'vitest';
import { listedEntries } from '../src/knex-list.ts';

describe('listedEntries', () => {
	it('reads the rows of the education table', () => {
		expect(
			listedEntries([
				{ id: 1, sort: 1, start_month: '2024-10', end_month: '2024-11' },
				{ id: 4, sort: null, start_month: '2025-09', end_month: null },
			]),
		).toEqual([
			{ id: 1, sort: 1, start_month: '2024-10', end_month: '2024-11' },
			{ id: 4, sort: null, start_month: '2025-09', end_month: null },
		]);
	});

	it('refuses rows without an integer ID or with a sort value that is not an integer', () => {
		expect(() => listedEntries({})).toThrow('The education rows are not a list.');
		expect(() => listedEntries([null])).toThrow('An education row is not an object.');
		expect(() => listedEntries([{ id: '1', sort: 1 }])).toThrow(
			'An education row has no integer ID.',
		);
		expect(() => listedEntries([{ id: 1, sort: '1' }])).toThrow(
			'The education row 1 has a sort value that is not an integer.',
		);
		expect(() => listedEntries([{ id: 1, sort: 1.5 }])).toThrow(
			'The education row 1 has a sort value that is not an integer.',
		);
	});
});
