/**
 * Checks how the versioned configuration lays out the lists in the Studio:
 * every list is ordered by hand through a hidden integer `sort` field, and
 * the shared presets keep the rows sorted by it, so that they can be dragged.
 */

import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import {
	dataDirectory,
	readSchemaSnapshot,
	type SchemaSnapshot,
} from '../../src/runtime/sync-files.ts';

const syncRoot = join(resolve(dirname(fileURLToPath(import.meta.url)), '..', '..'), 'sync');

type Row = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is Row {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function record(value: unknown): Row {
	return isRecord(value) ? value : {};
}

async function presets(): Promise<Row[]> {
	const directory = dataDirectory(syncRoot);
	const file = (await readdir(directory)).find((name) => name.startsWith('directus-presets_'));
	if (file === undefined) {
		throw new Error('No directus-presets file');
	}
	const content: unknown = JSON.parse(await readFile(join(directory, file), 'utf8'));
	return isRecord(content) && Array.isArray(content.records)
		? content.records.filter(isRecord)
		: [];
}

let snapshot: SchemaSnapshot;

/** Collections with a table that are not singletons. */
function lists(): Row[] {
	return snapshot.collections.filter(
		(collection) => record(collection.meta).singleton === false && isRecord(collection.schema),
	);
}

beforeAll(async () => {
	snapshot = await readSchemaSnapshot(syncRoot);
});

describe('Studio lists of the versioned configuration', () => {
	it('order every list by hand through a hidden integer sort field', () => {
		expect(lists().length).toBeGreaterThan(0);
		const problems = lists().flatMap((collection) => {
			const name = String(collection.collection);
			if (record(collection.meta).sort_field !== 'sort') {
				return [`${name} has no sort field`];
			}
			const field = snapshot.fields.find(
				(entry) => entry.collection === name && entry.field === 'sort',
			);
			if (field?.type !== 'integer' || record(field.meta).hidden !== true) {
				return [`${name}.sort is not a hidden integer`];
			}
			return [];
		});
		expect(problems).toEqual([]);
	});

	it('keep the rows of the shared presets sorted by the sort field, so that they can be dragged', async () => {
		const sortFields = new Map(
			lists().map((collection) => [
				String(collection.collection),
				record(collection.meta).sort_field,
			]),
		);
		const problems = (await presets()).flatMap((preset) => {
			const sortField = sortFields.get(String(preset.collection));
			if (sortField === undefined) {
				return [];
			}
			return Object.entries(record(preset.layout_query)).flatMap(([layout, query]) => {
				const sort = record(query).sort;
				return sort === undefined || JSON.stringify(sort) === JSON.stringify([sortField])
					? []
					: [`${String(preset.collection)} (${layout}) sorts by ${JSON.stringify(sort)}`];
			});
		});
		expect(problems).toEqual([]);
	});
});
