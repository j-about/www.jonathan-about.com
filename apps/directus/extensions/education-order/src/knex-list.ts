/**
 * The education list read and renumbered through the database connection
 * Directus gives a filter hook (Knex, bound to the transaction of the save).
 * The sort values are written directly, as Directus itself does when a row
 * is dragged (`POST /utils/sort/<collection>`).
 */

import type { defineHook } from '@directus/extensions-sdk';
import type { EducationList, ListedEntry } from './placement.ts';

type RegisterFunctions = Parameters<Parameters<typeof defineHook>[0]>[0];
type DirectusFilterHandler = Parameters<RegisterFunctions['filter']>[1];

/** The database connection of a filter hook. */
export type Database = Parameters<DirectusFilterHandler>[2]['database'];

const TABLE = 'education';

/** Reads the rows of `entries` as listed entries; throws on a row of another shape. */
export function listedEntries(rows: unknown): ListedEntry[] {
	if (!Array.isArray(rows)) {
		throw new TypeError('The education rows are not a list.');
	}
	return rows.map((row: unknown): ListedEntry => {
		if (typeof row !== 'object' || row === null) {
			throw new TypeError('An education row is not an object.');
		}
		const id: unknown = Reflect.get(row, 'id');
		const sort: unknown = Reflect.get(row, 'sort');
		if (!Number.isInteger(id) || typeof id !== 'number') {
			throw new TypeError('An education row has no integer ID.');
		}
		if (sort !== null && (typeof sort !== 'number' || !Number.isInteger(sort))) {
			throw new TypeError(
				`The education row ${String(id)} has a sort value that is not an integer.`,
			);
		}
		return {
			id,
			sort,
			start_month: Reflect.get(row, 'start_month'),
			end_month: Reflect.get(row, 'end_month'),
		};
	});
}

export function knexEducationList(database: Database): EducationList {
	return {
		async entries() {
			const rows: unknown = await database(TABLE)
				.select('id', 'sort', 'start_month', 'end_month')
				.orderBy([
					{ column: 'sort', order: 'asc', nulls: 'last' },
					{ column: 'id', order: 'asc' },
				]);
			return listedEntries(rows);
		},
		async setSorts(changes) {
			for (const { id, sort } of changes) {
				await database(TABLE).where('id', id).update({ sort });
			}
		},
	};
}
