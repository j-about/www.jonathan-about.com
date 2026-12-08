/**
 * Access to the versioned Environment Sync files.
 *
 * Layout written by `d6s sync pull` and committed under `apps/directus/sync`:
 *
 *   directus.config.json
 *   directus/<project>/schema/metadata.json   snapshot header and file list
 *   directus/<project>/schema/*.json           one file per collection
 *   directus/<project>/data/metadata.json      file list
 *   directus/<project>/data/*.json             one file per system collection
 *   directus/<project>/id_map.json             source-to-target primary keys
 */

import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { InvalidSyncFilesError } from './errors.ts';

export const SYNC_PROJECT = 'default';

/** Profile name the startup runtime uses for its own Directus instance. */
export const RUNTIME_PROFILE = 'runtime';

/** Environment variable `d6s` reads the token of the `runtime` profile from. */
export const RUNTIME_TOKEN_VARIABLE = 'DIRECTUS_RUNTIME_TOKEN';

export interface SchemaSnapshot {
	version: number;
	directus: string;
	vendor: string;
	collections: Record<string, unknown>[];
	fields: Record<string, unknown>[];
	systemFields: Record<string, unknown>[];
	relations: Record<string, unknown>[];
}

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function readJson(path: string): Promise<unknown> {
	let text: string;
	try {
		text = await readFile(path, 'utf8');
	} catch (error) {
		throw new InvalidSyncFilesError(`Cannot read ${path}`, { cause: error });
	}
	try {
		return JSON.parse(text) as unknown;
	} catch (error) {
		throw new InvalidSyncFilesError(`${path} is not valid JSON`, { cause: error });
	}
}

function recordList(value: unknown, path: string, key: string): UnknownRecord[] {
	if (value === undefined) {
		return [];
	}
	if (!Array.isArray(value) || !value.every(isRecord)) {
		throw new InvalidSyncFilesError(`${path}: ${key} must be a list of objects`);
	}
	return value;
}

export function schemaDirectory(syncRoot: string): string {
	return join(syncRoot, 'directus', SYNC_PROJECT, 'schema');
}

export function dataDirectory(syncRoot: string): string {
	return join(syncRoot, 'directus', SYNC_PROJECT, 'data');
}

interface Manifest {
	readonly files: readonly string[];
	readonly raw: UnknownRecord;
}

async function readManifest(directory: string): Promise<Manifest> {
	const path = join(directory, 'metadata.json');
	const raw = await readJson(path);
	if (!isRecord(raw)) {
		throw new InvalidSyncFilesError(`${path} must be an object`);
	}
	const files = raw.files;
	if (!Array.isArray(files) || !files.every((file) => typeof file === 'string')) {
		throw new InvalidSyncFilesError(`${path}: files must be a list of file names`);
	}
	for (const file of files) {
		if (file.includes('/') || file.includes('\\') || !file.endsWith('.json')) {
			throw new InvalidSyncFilesError(`${path}: ${file} is not a sync file name`);
		}
	}
	return { files, raw };
}

/**
 * Assembles the schema snapshot from the per-collection files, the way
 * `d6s sync push` does before sending it to `POST /schema/diff`.
 */
export async function readSchemaSnapshot(syncRoot: string): Promise<SchemaSnapshot> {
	const directory = schemaDirectory(syncRoot);
	const manifest = await readManifest(directory);
	const header = manifest.raw.snapshot;
	if (
		!isRecord(header) ||
		typeof header.version !== 'number' ||
		typeof header.directus !== 'string' ||
		typeof header.vendor !== 'string'
	) {
		throw new InvalidSyncFilesError(
			`${join(directory, 'metadata.json')}: snapshot must give version, directus and vendor`,
		);
	}
	const snapshot: SchemaSnapshot = {
		version: header.version,
		directus: header.directus,
		vendor: header.vendor,
		collections: [],
		fields: [],
		systemFields: [],
		relations: [],
	};
	for (const file of manifest.files) {
		const path = join(directory, file);
		const content = await readJson(path);
		if (!isRecord(content)) {
			throw new InvalidSyncFilesError(`${path} must be an object`);
		}
		const definition = content.definition;
		if (definition !== null && definition !== undefined) {
			if (!isRecord(definition)) {
				throw new InvalidSyncFilesError(`${path}: definition must be an object or null`);
			}
			snapshot.collections.push(definition);
		}
		snapshot.fields.push(...recordList(content.fields, path, 'fields'));
		snapshot.systemFields.push(...recordList(content.systemFields, path, 'systemFields'));
		snapshot.relations.push(...recordList(content.relations, path, 'relations'));
	}
	return snapshot;
}

/**
 * Copies the committed sync files into a new private directory and points the
 * `runtime` profile at the local Directus. `d6s` writes `id_map.json` next to
 * the files, so it works on this copy rather than on the image's read-only files.
 */
export async function prepareWorkingCopy(syncRoot: string, directusUrl: string): Promise<string> {
	const workingDirectory = await mkdtemp(join(tmpdir(), 'directus-sync-'));
	await cp(join(syncRoot, 'directus'), join(workingDirectory, 'directus'), { recursive: true });
	const config = {
		profiles: { [RUNTIME_PROFILE]: { url: directusUrl } },
		directory: 'directus',
	};
	await writeFile(
		join(workingDirectory, 'directus.config.json'),
		`${JSON.stringify(config, null, '\t')}\n`,
		{ mode: 0o600 },
	);
	return workingDirectory;
}

/** Settings that differ between environments and are injected at startup instead of being versioned. */
export const ENVIRONMENT_SETTINGS = ['preview_base_url', 'visual_editor_urls'] as const;

/** Data files that are left out of the versioned configuration. */
const EXCLUDED_DATA_COLLECTIONS = new Set(['directus_folders']);

export interface NormalisationResult {
	readonly removedFiles: readonly string[];
}

/**
 * Brings freshly pulled sync files into their committed form:
 * - the media-library folders file is dropped, because folders are content
 *   that Jonathan organises in the Studio and a mirror push would delete them;
 * - the settings that depend on the environment are removed from the settings
 *   record, so that a push never overwrites the values injected at startup.
 */
export async function normalisePulledFiles(syncRoot: string): Promise<NormalisationResult> {
	const directory = dataDirectory(syncRoot);
	const manifest = await readManifest(directory);
	const kept: string[] = [];
	const removed: string[] = [];
	for (const file of manifest.files) {
		const path = join(directory, file);
		const content = await readJson(path);
		if (!isRecord(content) || typeof content.collection !== 'string') {
			throw new InvalidSyncFilesError(`${path} must name its collection`);
		}
		const collection = content.collection;
		if (EXCLUDED_DATA_COLLECTIONS.has(collection)) {
			await rm(path);
			removed.push(file);
			continue;
		}
		kept.push(file);
		if (collection === 'directus_settings') {
			const records = recordList(content.records, path, 'records');
			for (const record of records) {
				for (const key of ENVIRONMENT_SETTINGS) {
					delete record[key];
				}
			}
			await writeFile(path, `${JSON.stringify(content, null, 2)}\n`);
		}
	}
	const metadata = { ...manifest.raw, files: kept };
	await writeFile(join(directory, 'metadata.json'), `${JSON.stringify(metadata, null, 2)}\n`);
	return { removedFiles: removed };
}
