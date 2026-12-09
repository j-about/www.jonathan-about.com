/**
 * Place of a new education entry in the list: before the first entry, in
 * list order, that it is more recent than, or last when there is none. In a
 * list ordered most recent first, the new entry lands at its date.
 *
 * The list is renumbered from 1 around the new entry, so that entries without
 * a sort value get one in the order the website shows them.
 */

/** Months of an entry as Directus stores them: `YYYY-MM`, no end month while it is ongoing. */
export interface EntryMonths {
	readonly start_month: unknown;
	readonly end_month: unknown;
}

/** An entry of the list, in list order. */
export interface ListedEntry extends EntryMonths {
	readonly id: number;
	readonly sort: number | null;
}

export interface SortChange {
	readonly id: number;
	readonly sort: number;
}

/** The education list as the hook reads and renumbers it. */
export interface EducationList {
	/** Every entry, in list order: by sort value, entries without one last, then by ID. */
	entries(): Promise<readonly ListedEntry[]>;
	setSorts(changes: readonly SortChange[]): Promise<void>;
}

export interface Placement {
	/** Sort value of the new entry. */
	readonly sort: number;
	/** New sort values of the listed entries whose value changes. */
	readonly changes: readonly SortChange[];
}

const MONTH = /^[0-9]{4}-(0[1-9]|1[0-2])$/;

/** Sorts after every month, so that an ongoing entry is the most recent of those that start together. */
const ONGOING = '9999-99';

function month(value: unknown): string | null {
	return typeof value === 'string' && MONTH.test(value) ? value : null;
}

/** End month of an entry, `ONGOING` when it has none. */
function endOf(entry: EntryMonths): string {
	return month(entry.end_month) ?? ONGOING;
}

/**
 * Whether `entry` is more recent than `other`: it starts later, or both start
 * in the same month and `entry` ends later (an ongoing entry ends last). An
 * entry without a valid start month is more recent than none.
 */
export function isMoreRecent(entry: EntryMonths, other: EntryMonths): boolean {
	const start = month(entry.start_month);
	const otherStart = month(other.start_month);
	if (start === null || otherStart === null) {
		return false;
	}
	if (start !== otherStart) {
		return start > otherStart;
	}
	return endOf(entry) > endOf(other);
}

export function placeNewEntry(list: readonly ListedEntry[], entry: EntryMonths): Placement {
	const found = list.findIndex((listed) => isMoreRecent(entry, listed));
	const position = found === -1 ? list.length : found;
	const changes = list.flatMap((listed, index) => {
		const sort = index < position ? index + 1 : index + 2;
		return listed.sort === sort ? [] : [{ id: listed.id, sort }];
	});
	return { sort: position + 1, changes };
}
