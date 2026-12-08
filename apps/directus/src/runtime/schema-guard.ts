/**
 * Classification of a Directus schema diff.
 *
 * `POST /schema/diff?mode=mirror` compares the live schema with the versioned
 * snapshot and returns, per collection and per field, a list of deep-diff
 * entries (`N` added, `D` deleted, `E` edited, `A` array change) whose `lhs`
 * is the live value and `rhs` the versioned one. This module finds the entries
 * that would drop data or alter it destructively when applied, so that the
 * startup can refuse them unless the deployment explicitly allows them.
 */

import { InvalidSyncFilesError } from './errors.ts';

export interface DiffEntry {
	readonly kind: 'N' | 'D' | 'E' | 'A';
	readonly path?: readonly (string | number)[];
	readonly lhs?: unknown;
	readonly rhs?: unknown;
}

export interface CollectionDiff {
	readonly collection: string;
	readonly diff: readonly DiffEntry[];
}

export interface FieldDiff {
	readonly collection: string;
	readonly field: string;
	readonly diff: readonly DiffEntry[];
}

export interface RelationDiff {
	readonly collection: string;
	readonly field: string;
	readonly related_collection?: string | null;
	readonly diff: readonly DiffEntry[];
}

export interface SchemaDiff {
	readonly collections: readonly CollectionDiff[];
	readonly fields: readonly FieldDiff[];
	readonly systemFields: readonly FieldDiff[];
	readonly relations: readonly RelationDiff[];
}

export type SchemaChangeKind =
	| 'drop-collection'
	| 'drop-field'
	| 'drop-column'
	| 'change-type'
	| 'shrink-length'
	| 'shrink-precision'
	| 'shrink-scale'
	| 'add-not-null'
	| 'add-unique'
	| 'change-primary-key';

/** One destructive change, described without any content value. */
export interface SchemaChange {
	readonly kind: SchemaChangeKind;
	readonly collection: string;
	readonly field: string | null;
	readonly from: unknown;
	readonly to: unknown;
}

/** One change of any kind, for the log of what a deployment applied. */
export interface SchemaChangeSummary {
	readonly target: 'collection' | 'field' | 'system field' | 'relation';
	readonly collection: string;
	readonly field: string | null;
	readonly kind: DiffEntry['kind'];
	readonly path: string | null;
}

export const EMPTY_SCHEMA_DIFF: SchemaDiff = {
	collections: [],
	fields: [],
	systemFields: [],
	relations: [],
};

type UnknownRecord = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is UnknownRecord {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseEntries(value: unknown, where: string): DiffEntry[] {
	if (!Array.isArray(value)) {
		throw new InvalidSyncFilesError(`Schema diff: ${where} has no diff list`);
	}
	return value.map((entry: unknown, index) => {
		if (!isRecord(entry)) {
			throw new InvalidSyncFilesError(
				`Schema diff: ${where} entry ${String(index)} is not an object`,
			);
		}
		const kind = entry.kind;
		if (kind !== 'N' && kind !== 'D' && kind !== 'E' && kind !== 'A') {
			throw new InvalidSyncFilesError(
				`Schema diff: ${where} entry ${String(index)} has an unknown kind`,
			);
		}
		const path = entry.path;
		if (
			path !== undefined &&
			!(
				Array.isArray(path) &&
				path.every((part) => typeof part === 'string' || typeof part === 'number')
			)
		) {
			throw new InvalidSyncFilesError(
				`Schema diff: ${where} entry ${String(index)} has an invalid path`,
			);
		}
		const parsed: { -readonly [K in keyof DiffEntry]: DiffEntry[K] } = { kind };
		if (path !== undefined) {
			parsed.path = path as (string | number)[];
		}
		if ('lhs' in entry) {
			parsed.lhs = entry.lhs;
		}
		if ('rhs' in entry) {
			parsed.rhs = entry.rhs;
		}
		return parsed;
	});
}

function requireString(record: UnknownRecord, key: string, where: string): string {
	const value = record[key];
	if (typeof value !== 'string' || value === '') {
		throw new InvalidSyncFilesError(`Schema diff: ${where} has no ${key}`);
	}
	return value;
}

function parseList<T>(value: unknown, name: string, parseItem: (item: UnknownRecord) => T): T[] {
	if (value === undefined) {
		return [];
	}
	if (!Array.isArray(value)) {
		throw new InvalidSyncFilesError(`Schema diff: ${name} is not a list`);
	}
	return value.map((item: unknown) => {
		if (!isRecord(item)) {
			throw new InvalidSyncFilesError(`Schema diff: an item of ${name} is not an object`);
		}
		return parseItem(item);
	});
}

/** Validates the `diff` object returned by `POST /schema/diff`. */
export function parseSchemaDiff(value: unknown): SchemaDiff {
	if (!isRecord(value)) {
		throw new InvalidSyncFilesError('Schema diff: the response is not an object');
	}
	const parseField = (name: string) => (item: UnknownRecord) => {
		const collection = requireString(item, 'collection', name);
		const field = requireString(item, 'field', `${name} ${collection}`);
		return { collection, field, diff: parseEntries(item.diff, `${collection}.${field}`) };
	};
	return {
		collections: parseList(value.collections, 'collections', (item) => {
			const collection = requireString(item, 'collection', 'collections');
			return { collection, diff: parseEntries(item.diff, collection) };
		}),
		fields: parseList(value.fields, 'fields', parseField('fields')),
		systemFields: parseList(value.systemFields, 'systemFields', parseField('systemFields')),
		relations: parseList(value.relations, 'relations', parseField('relations')),
	};
}

function hasColumn(definition: unknown): boolean {
	return isRecord(definition) && isRecord(definition.schema);
}

function pathKey(entry: DiffEntry): string {
	return entry.path === undefined ? '' : entry.path.map(String).join('.');
}

function isShrink(from: unknown, to: unknown): boolean {
	if (typeof to !== 'number') {
		return false;
	}
	return from === null || from === undefined || (typeof from === 'number' && to < from);
}

function fieldChangeKind(entry: DiffEntry): SchemaChangeKind | null {
	const key = pathKey(entry);
	if (key === '') {
		return entry.kind === 'D' && hasColumn(entry.lhs) ? 'drop-field' : null;
	}
	if (key === 'schema') {
		return entry.kind === 'D' && isRecord(entry.lhs) ? 'drop-column' : null;
	}
	if (entry.kind !== 'E') {
		return null;
	}
	switch (key) {
		case 'type':
			return entry.lhs === 'alias' ? null : 'change-type';
		case 'schema.data_type':
			return 'change-type';
		case 'schema.max_length':
			return isShrink(entry.lhs, entry.rhs) ? 'shrink-length' : null;
		case 'schema.numeric_precision':
			return isShrink(entry.lhs, entry.rhs) ? 'shrink-precision' : null;
		case 'schema.numeric_scale':
			return isShrink(entry.lhs, entry.rhs) ? 'shrink-scale' : null;
		case 'schema.is_nullable':
			return entry.lhs === true && entry.rhs === false ? 'add-not-null' : null;
		case 'schema.is_unique':
			return entry.lhs === false && entry.rhs === true ? 'add-unique' : null;
		case 'schema.is_primary_key':
			return 'change-primary-key';
		default:
			return null;
	}
}

/** Lists the changes that would drop data or alter it destructively. */
export function findDestructiveChanges(diff: SchemaDiff): SchemaChange[] {
	const changes: SchemaChange[] = [];
	for (const collection of diff.collections) {
		for (const entry of collection.diff) {
			if (pathKey(entry) === '' && entry.kind === 'D' && hasColumn(entry.lhs)) {
				changes.push({
					kind: 'drop-collection',
					collection: collection.collection,
					field: null,
					from: null,
					to: null,
				});
			}
		}
	}
	for (const field of [...diff.fields, ...diff.systemFields]) {
		const seen = new Set<SchemaChangeKind>();
		for (const entry of field.diff) {
			const kind = fieldChangeKind(entry);
			if (kind === null || seen.has(kind)) {
				continue;
			}
			seen.add(kind);
			const isWholeField = kind === 'drop-field' || kind === 'drop-column';
			changes.push({
				kind,
				collection: field.collection,
				field: field.field,
				from: isWholeField ? null : (entry.lhs ?? null),
				to: isWholeField ? null : (entry.rhs ?? null),
			});
		}
	}
	return changes;
}

/** Lists every change of the diff, without values, for the deployment log. */
export function summariseSchemaDiff(diff: SchemaDiff): SchemaChangeSummary[] {
	const summary: SchemaChangeSummary[] = [];
	const add = (
		target: SchemaChangeSummary['target'],
		collection: string,
		field: string | null,
		entries: readonly DiffEntry[],
	): void => {
		for (const entry of entries) {
			const key = pathKey(entry);
			summary.push({ target, collection, field, kind: entry.kind, path: key === '' ? null : key });
		}
	};
	for (const item of diff.collections) {
		add('collection', item.collection, null, item.diff);
	}
	for (const item of diff.fields) {
		add('field', item.collection, item.field, item.diff);
	}
	for (const item of diff.systemFields) {
		add('system field', item.collection, item.field, item.diff);
	}
	for (const item of diff.relations) {
		add('relation', item.collection, item.field, item.diff);
	}
	return summary;
}
