import { describe, expect, it } from 'vitest';
import { isMoreRecent, type ListedEntry, placeNewEntry } from '../src/placement.ts';

const RECENT: ListedEntry = { id: 1, sort: 1, start_month: '2024-10', end_month: '2024-11' };
const MIDDLE: ListedEntry = { id: 2, sort: 2, start_month: '2024-04', end_month: '2024-06' };
const OLD: ListedEntry = { id: 3, sort: 3, start_month: '2013-10', end_month: '2016-06' };

/** The seeded list, most recent first. */
const SEEDED: readonly ListedEntry[] = [RECENT, MIDDLE, OLD];

describe('isMoreRecent', () => {
	it('compares the start months first', () => {
		expect(isMoreRecent({ start_month: '2025-09', end_month: null }, RECENT)).toBe(true);
		expect(isMoreRecent({ start_month: '2020-01', end_month: null }, MIDDLE)).toBe(false);
	});

	it('puts an ongoing entry before an ended one that starts the same month', () => {
		const ended = { start_month: '2024-10', end_month: '2024-11' };
		expect(isMoreRecent({ start_month: '2024-10', end_month: null }, ended)).toBe(true);
		expect(isMoreRecent({ start_month: '2024-10', end_month: '' }, ended)).toBe(true);
		expect(isMoreRecent({ start_month: '2024-10', end_month: '2025-01' }, ended)).toBe(true);
		expect(isMoreRecent({ start_month: '2024-10', end_month: '2024-11' }, ended)).toBe(false);
	});

	it('never puts an entry without a valid start month before another', () => {
		expect(isMoreRecent({ start_month: undefined, end_month: null }, OLD)).toBe(false);
		expect(isMoreRecent({ start_month: '2025-13', end_month: null }, OLD)).toBe(false);
		expect(
			isMoreRecent({ start_month: '2025-09', end_month: null }, { ...OLD, start_month: null }),
		).toBe(false);
	});
});

describe('placeNewEntry', () => {
	it('puts the most recent entry first and moves the others down', () => {
		expect(placeNewEntry(SEEDED, { start_month: '2025-09', end_month: null })).toEqual({
			sort: 1,
			changes: [
				{ id: 1, sort: 2 },
				{ id: 2, sort: 3 },
				{ id: 3, sort: 4 },
			],
		});
	});

	it('puts an entry between two others at its date', () => {
		expect(placeNewEntry(SEEDED, { start_month: '2020-09', end_month: '2021-06' })).toEqual({
			sort: 3,
			changes: [{ id: 3, sort: 4 }],
		});
	});

	it('puts the oldest entry last, without moving the others', () => {
		expect(placeNewEntry(SEEDED, { start_month: '2010-09', end_month: '2012-06' })).toEqual({
			sort: 4,
			changes: [],
		});
	});

	it('puts an entry after those with the same months', () => {
		expect(placeNewEntry(SEEDED, { start_month: '2024-04', end_month: '2024-06' })).toEqual({
			sort: 3,
			changes: [{ id: 3, sort: 4 }],
		});
	});

	it('puts an entry without a valid start month last', () => {
		expect(placeNewEntry(SEEDED, { start_month: 'soon', end_month: null })).toEqual({
			sort: 4,
			changes: [],
		});
	});

	it('follows the order of the list when it is not chronological', () => {
		const reordered = [OLD, RECENT, MIDDLE];
		expect(placeNewEntry(reordered, { start_month: '2020-01', end_month: '2020-06' })).toEqual({
			sort: 1,
			changes: [
				{ id: 3, sort: 2 },
				{ id: 1, sort: 3 },
				{ id: 2, sort: 4 },
			],
		});
	});

	it('numbers the entries without a sort value in list order', () => {
		const unnumbered = SEEDED.map((entry) => ({ ...entry, sort: null }));
		expect(placeNewEntry(unnumbered, { start_month: '2024-05', end_month: null })).toEqual({
			sort: 2,
			changes: [
				{ id: 1, sort: 1 },
				{ id: 2, sort: 3 },
				{ id: 3, sort: 4 },
			],
		});
	});

	it('starts an empty list at 1', () => {
		expect(placeNewEntry([], { start_month: '2024-05', end_month: null })).toEqual({
			sort: 1,
			changes: [],
		});
	});
});
