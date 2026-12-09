/**
 * Registration of the placement of a new education entry on the filter event
 * Directus emits before it stores a created item, inside the transaction of
 * the save: the renumbered list and the new entry are stored together, or
 * not at all when the save fails.
 */

import { type Database, knexEducationList } from './knex-list.ts';
import { type EducationList, placeNewEntry } from './placement.ts';

export const EVENT = 'education.items.create';

type Payload = Readonly<Record<string, unknown>>;

function isPayload(value: unknown): value is Payload {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Gives a created entry without a sort value the sort value of its place,
 * and renumbers the list around it. An entry created with a sort value (the
 * seed, an import) keeps it.
 */
export async function positionNewEntry(payload: unknown, list: EducationList): Promise<unknown> {
	if (!isPayload(payload) || typeof payload.sort === 'number') {
		return payload;
	}
	const placement = placeNewEntry(await list.entries(), {
		start_month: payload.start_month,
		end_month: payload.end_month,
	});
	await list.setSorts(placement.changes);
	return { ...payload, sort: placement.sort };
}

export type FilterHandler = (
	payload: unknown,
	meta: Readonly<Record<string, unknown>>,
	context: { readonly database: Database },
) => Promise<unknown>;

/** Registers the placement with the `filter` function Directus gives a hook. */
export function registerEducationOrder(
	filter: (event: string, handler: FilterHandler) => void,
): void {
	filter(EVENT, (payload, _meta, { database }) =>
		positionNewEntry(payload, knexEducationList(database)),
	);
}
