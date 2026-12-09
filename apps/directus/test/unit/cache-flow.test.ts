/**
 * Checks the trigger of the cache invalidation flow in the versioned
 * configuration: it runs after every change a visitor can see, including a
 * reordering of a list by drag and drop, which Directus emits as
 * `items.sort` and not as an update.
 */

import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { dataDirectory, readSchemaSnapshot } from '../../src/runtime/sync-files.ts';

const syncRoot = join(resolve(dirname(fileURLToPath(import.meta.url)), '..', '..'), 'sync');

/** Primary key of the cache invalidation flow in the versioned configuration. */
const CACHE_FLOW_ID = '4d0bc351-77e8-4bd9-9cb5-da3c70e270a0';

type Row = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is Row {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function flows(): Promise<Row[]> {
	const directory = dataDirectory(syncRoot);
	const file = (await readdir(directory)).find((name) => name.startsWith('directus-flows_'));
	if (file === undefined) {
		throw new Error('No directus-flows file');
	}
	const content: unknown = JSON.parse(await readFile(join(directory, file), 'utf8'));
	return isRecord(content) && Array.isArray(content.records)
		? content.records.filter(isRecord)
		: [];
}

let trigger: Row;

beforeAll(async () => {
	const flow = (await flows()).find((record) => record.id === CACHE_FLOW_ID);
	if (flow === undefined || !isRecord(flow.options)) {
		throw new Error('No cache invalidation flow with options');
	}
	expect(flow).toMatchObject({ trigger: 'event', status: 'active' });
	trigger = flow.options;
});

describe('cache invalidation flow', () => {
	it('runs after the change, without blocking the save', () => {
		expect(trigger.type).toBe('action');
	});

	it('runs on every create, update, delete and reordering of an item, and on every upload', () => {
		expect(trigger.scope).toEqual(
			expect.arrayContaining([
				'items.create',
				'items.update',
				'items.delete',
				'items.sort',
				'files.upload',
			]),
		);
	});

	it('watches every content collection and the files', async () => {
		const snapshot = await readSchemaSnapshot(syncRoot);
		const content = snapshot.collections
			.filter((collection) => isRecord(collection.schema))
			.map((collection) => String(collection.collection));
		expect(content.length).toBe(10);
		expect([...(Array.isArray(trigger.collections) ? trigger.collections : [])].sort()).toEqual(
			[...content, 'directus_files'].sort(),
		);
	});
});
