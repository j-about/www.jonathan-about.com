import { describe, expect, it } from 'vitest';
import {
	EVENT,
	type FilterHandler,
	positionNewEntry,
	registerEducationOrder,
} from '../src/hook.ts';
import type { EducationList, ListedEntry, SortChange } from '../src/placement.ts';

/** An in-memory list that records the sort values written to it. */
class MemoryList implements EducationList {
	readonly written: SortChange[] = [];
	reads = 0;
	private readonly listed: readonly ListedEntry[];

	constructor(listed: readonly ListedEntry[]) {
		this.listed = listed;
	}

	async entries(): Promise<readonly ListedEntry[]> {
		this.reads += 1;
		return this.listed;
	}

	async setSorts(changes: readonly SortChange[]): Promise<void> {
		this.written.push(...changes);
	}
}

const SEEDED: readonly ListedEntry[] = [
	{ id: 1, sort: 1, start_month: '2024-10', end_month: '2024-11' },
	{ id: 2, sort: 2, start_month: '2024-04', end_month: '2024-06' },
	{ id: 3, sort: 3, start_month: '2013-10', end_month: '2016-06' },
];

describe('education-order hook', () => {
	it('places the education entries created, and nothing else', () => {
		const registered: [string, FilterHandler][] = [];
		registerEducationOrder((event, handler) => {
			registered.push([event, handler]);
		});
		expect(EVENT).toBe('education.items.create');
		expect(registered.map(([event]) => event)).toEqual([EVENT]);
	});

	it('gives a new entry the sort value of its dates and renumbers the list', async () => {
		const list = new MemoryList(SEEDED);
		const payload = { school: 'School', start_month: '2025-09', end_month: null };
		expect(await positionNewEntry(payload, list)).toEqual({ ...payload, sort: 1 });
		expect(list.written).toEqual([
			{ id: 1, sort: 2 },
			{ id: 2, sort: 3 },
			{ id: 3, sort: 4 },
		]);
		expect(payload).not.toHaveProperty('sort');
	});

	it('places an entry whose sort value is null', async () => {
		const list = new MemoryList(SEEDED);
		expect(await positionNewEntry({ start_month: '2010-09', sort: null }, list)).toEqual({
			start_month: '2010-09',
			sort: 4,
		});
		expect(list.written).toEqual([]);
	});

	it('keeps the sort value an entry is created with, without reading the list', async () => {
		const list = new MemoryList(SEEDED);
		const payload = { start_month: '2025-09', sort: 7 };
		expect(await positionNewEntry(payload, list)).toBe(payload);
		expect(list.reads).toBe(0);
	});

	it('leaves a payload that is not an item to Directus', async () => {
		const list = new MemoryList(SEEDED);
		expect(await positionNewEntry(null, list)).toBeNull();
		expect(await positionNewEntry([], list)).toEqual([]);
		expect(list.reads).toBe(0);
	});
});
