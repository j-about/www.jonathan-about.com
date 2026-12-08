import { describe, expect, it } from 'vitest';
import { InvalidSyncFilesError } from '../../src/runtime/errors.ts';
import {
	type DiffEntry,
	EMPTY_SCHEMA_DIFF,
	findDestructiveChanges,
	parseSchemaDiff,
	type SchemaDiff,
	summariseSchemaDiff,
} from '../../src/runtime/schema-guard.ts';

const column = { data_type: 'character varying', max_length: 60, is_nullable: true };

function fieldDiff(collection: string, field: string, ...diff: DiffEntry[]): SchemaDiff {
	return { ...EMPTY_SCHEMA_DIFF, fields: [{ collection, field, diff }] };
}

describe('parseSchemaDiff', () => {
	it('accepts a diff with every section', () => {
		const diff = parseSchemaDiff({
			collections: [{ collection: 'pages', diff: [{ kind: 'N', rhs: { collection: 'pages' } }] }],
			fields: [
				{
					collection: 'pages',
					field: 'route',
					diff: [{ kind: 'E', path: ['type'], lhs: 'string', rhs: 'text' }],
				},
			],
			systemFields: [],
			relations: [
				{
					collection: 'skills',
					field: 'skill_group',
					related_collection: 'skill_groups',
					diff: [{ kind: 'D', lhs: {} }],
				},
			],
		});
		expect(diff.collections).toHaveLength(1);
		expect(diff.fields[0]?.diff[0]).toEqual({
			kind: 'E',
			path: ['type'],
			lhs: 'string',
			rhs: 'text',
		});
		expect(diff.relations[0]?.field).toBe('skill_group');
	});

	it('treats missing sections as empty', () => {
		expect(parseSchemaDiff({})).toEqual(EMPTY_SCHEMA_DIFF);
	});

	it.each([
		['a non-object response', null],
		['a section that is not a list', { fields: {} }],
		['an item without collection', { collections: [{ diff: [] }] }],
		['a field without name', { fields: [{ collection: 'pages', diff: [] }] }],
		['an item without diff list', { collections: [{ collection: 'pages' }] }],
		['an unknown entry kind', { collections: [{ collection: 'pages', diff: [{ kind: 'X' }] }] }],
		[
			'an invalid path',
			{ collections: [{ collection: 'pages', diff: [{ kind: 'E', path: [{}] }] }] },
		],
	])('rejects %s', (_label, value) => {
		expect(() => parseSchemaDiff(value)).toThrow(InvalidSyncFilesError);
	});
});

describe('findDestructiveChanges', () => {
	it('finds nothing in an empty diff', () => {
		expect(findDestructiveChanges(EMPTY_SCHEMA_DIFF)).toEqual([]);
	});

	it('reports a dropped collection that has a table', () => {
		const diff: SchemaDiff = {
			...EMPTY_SCHEMA_DIFF,
			collections: [
				{
					collection: 'projects',
					diff: [{ kind: 'D', lhs: { collection: 'projects', schema: { name: 'projects' } } }],
				},
			],
		};
		expect(findDestructiveChanges(diff)).toEqual([
			{ kind: 'drop-collection', collection: 'projects', field: null, from: null, to: null },
		]);
	});

	it('ignores a dropped folder collection, which has no table', () => {
		const diff: SchemaDiff = {
			...EMPTY_SCHEMA_DIFF,
			collections: [
				{
					collection: 'content',
					diff: [{ kind: 'D', lhs: { collection: 'content', schema: null } }],
				},
			],
		};
		expect(findDestructiveChanges(diff)).toEqual([]);
	});

	it('reports a dropped field that has a column, without its definition', () => {
		const changes = findDestructiveChanges(
			fieldDiff('pages', 'seo_title', { kind: 'D', lhs: { field: 'seo_title', schema: column } }),
		);
		expect(changes).toEqual([
			{ kind: 'drop-field', collection: 'pages', field: 'seo_title', from: null, to: null },
		]);
	});

	it('ignores a dropped alias field, which has no column', () => {
		expect(
			findDestructiveChanges(
				fieldDiff('site_settings', 'group_seo', {
					kind: 'D',
					lhs: { field: 'group_seo', schema: null },
				}),
			),
		).toEqual([]);
	});

	it('reports a field turned into an alias, which drops its column', () => {
		const changes = findDestructiveChanges(
			fieldDiff('pages', 'seo_title', { kind: 'D', path: ['schema'], lhs: column }),
		);
		expect(changes.map((change) => change.kind)).toEqual(['drop-column']);
	});

	it.each([
		['a type change', { kind: 'E', path: ['type'], lhs: 'string', rhs: 'integer' }, 'change-type'],
		[
			'a data type change',
			{ kind: 'E', path: ['schema', 'data_type'], lhs: 'text', rhs: 'integer' },
			'change-type',
		],
		[
			'a shorter length',
			{ kind: 'E', path: ['schema', 'max_length'], lhs: 255, rhs: 60 },
			'shrink-length',
		],
		[
			'a length set on an unbounded column',
			{ kind: 'E', path: ['schema', 'max_length'], lhs: null, rhs: 60 },
			'shrink-length',
		],
		[
			'a lower precision',
			{ kind: 'E', path: ['schema', 'numeric_precision'], lhs: 10, rhs: 5 },
			'shrink-precision',
		],
		[
			'a lower scale',
			{ kind: 'E', path: ['schema', 'numeric_scale'], lhs: 4, rhs: 2 },
			'shrink-scale',
		],
		[
			'a new not-null constraint',
			{ kind: 'E', path: ['schema', 'is_nullable'], lhs: true, rhs: false },
			'add-not-null',
		],
		[
			'a new unique constraint',
			{ kind: 'E', path: ['schema', 'is_unique'], lhs: false, rhs: true },
			'add-unique',
		],
		[
			'a primary key change',
			{ kind: 'E', path: ['schema', 'is_primary_key'], lhs: false, rhs: true },
			'change-primary-key',
		],
	] as const)('reports %s', (_label, entry, kind) => {
		const [change] = findDestructiveChanges(fieldDiff('pages', 'route', entry));
		expect(change).toEqual({
			kind,
			collection: 'pages',
			field: 'route',
			from: entry.lhs,
			to: entry.rhs,
		});
	});

	it.each([
		['an added field', { kind: 'N', rhs: { field: 'route', schema: column } }],
		['a longer length', { kind: 'E', path: ['schema', 'max_length'], lhs: 60, rhs: 255 }],
		['a removed length', { kind: 'E', path: ['schema', 'max_length'], lhs: 60, rhs: null }],
		[
			'a dropped not-null constraint',
			{ kind: 'E', path: ['schema', 'is_nullable'], lhs: false, rhs: true },
		],
		[
			'a dropped unique constraint',
			{ kind: 'E', path: ['schema', 'is_unique'], lhs: true, rhs: false },
		],
		['an alias that becomes a field', { kind: 'E', path: ['type'], lhs: 'alias', rhs: 'string' }],
		['a new default value', { kind: 'E', path: ['schema', 'default_value'], lhs: null, rhs: 'x' }],
		['a Studio label change', { kind: 'E', path: ['meta', 'note'], lhs: 'a', rhs: 'b' }],
		['a removed Studio option', { kind: 'D', path: ['meta', 'options'], lhs: { trim: true } }],
		['an added array item', { kind: 'A', path: ['meta', 'translations'] }],
	] as const)('accepts %s', (_label, entry) => {
		expect(findDestructiveChanges(fieldDiff('pages', 'route', entry))).toEqual([]);
	});

	it('checks system fields as well', () => {
		const diff: SchemaDiff = {
			...EMPTY_SCHEMA_DIFF,
			systemFields: [
				{
					collection: 'directus_users',
					field: 'email',
					diff: [{ kind: 'E', path: ['schema', 'is_unique'], lhs: false, rhs: true }],
				},
			],
		};
		expect(findDestructiveChanges(diff).map((change) => change.kind)).toEqual(['add-unique']);
	});

	it('reports each kind once per field', () => {
		const changes = findDestructiveChanges(
			fieldDiff(
				'pages',
				'route',
				{ kind: 'E', path: ['type'], lhs: 'string', rhs: 'integer' },
				{ kind: 'E', path: ['schema', 'data_type'], lhs: 'character varying', rhs: 'integer' },
				{ kind: 'E', path: ['schema', 'is_nullable'], lhs: true, rhs: false },
			),
		);
		expect(changes.map((change) => change.kind)).toEqual(['change-type', 'add-not-null']);
	});

	it('ignores relation changes, which drop constraints but no data', () => {
		const diff: SchemaDiff = {
			...EMPTY_SCHEMA_DIFF,
			relations: [
				{ collection: 'skills', field: 'skill_group', diff: [{ kind: 'D', lhs: { schema: {} } }] },
			],
		};
		expect(findDestructiveChanges(diff)).toEqual([]);
	});
});

describe('summariseSchemaDiff', () => {
	it('lists every entry with its target and path, without values', () => {
		const diff: SchemaDiff = {
			collections: [{ collection: 'pages', diff: [{ kind: 'N', rhs: { secret: 'value' } }] }],
			fields: [
				{
					collection: 'pages',
					field: 'route',
					diff: [{ kind: 'E', path: ['schema', 'max_length'], lhs: 64, rhs: 128 }],
				},
			],
			systemFields: [
				{
					collection: 'directus_users',
					field: 'email',
					diff: [{ kind: 'A', path: ['meta', 'options'] }],
				},
			],
			relations: [{ collection: 'skills', field: 'skill_group', diff: [{ kind: 'D', lhs: {} }] }],
		};
		const summary = summariseSchemaDiff(diff);
		expect(summary).toEqual([
			{ target: 'collection', collection: 'pages', field: null, kind: 'N', path: null },
			{
				target: 'field',
				collection: 'pages',
				field: 'route',
				kind: 'E',
				path: 'schema.max_length',
			},
			{
				target: 'system field',
				collection: 'directus_users',
				field: 'email',
				kind: 'A',
				path: 'meta.options',
			},
			{ target: 'relation', collection: 'skills', field: 'skill_group', kind: 'D', path: null },
		]);
		expect(JSON.stringify(summary)).not.toContain('value');
	});
});
