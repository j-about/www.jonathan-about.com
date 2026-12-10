import { randomUUID } from 'node:crypto';
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { InvalidSyncFilesError } from '../../src/runtime/errors.ts';
import {
	dataDirectory,
	ENVIRONMENT_SETTINGS,
	normalisePulledFiles,
	prepareWorkingCopy,
	RUNTIME_PROFILE,
	readDataCollections,
	readSchemaSnapshot,
	schemaDirectory,
} from '../../src/runtime/sync-files.ts';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const syncRoot = join(packageRoot, 'sync');

const temporaryDirectories: string[] = [];

async function temporaryCopy(): Promise<string> {
	const directory = await mkdtemp(join(tmpdir(), 'sync-files-test-'));
	temporaryDirectories.push(directory);
	await cp(syncRoot, directory, { recursive: true });
	return directory;
}

async function readJson(path: string): Promise<Record<string, unknown>> {
	return JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>;
}

async function dataFile(root: string, prefix: string): Promise<string> {
	const files = await readdir(dataDirectory(root));
	const file = files.find((name) => name.startsWith(prefix));
	if (file === undefined) {
		throw new Error(`No ${prefix} file`);
	}
	return join(dataDirectory(root), file);
}

type JsonRecord = Record<string, unknown>;

function isJsonRecord(value: unknown): value is JsonRecord {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The records of a data file's content; throws when the file holds no record list. */
function recordsOf(content: JsonRecord): JsonRecord[] {
	const records = content.records;
	if (!Array.isArray(records) || !records.every(isJsonRecord)) {
		throw new Error(`The data file of ${String(content.collection)} has no record list`);
	}
	return records;
}

/** The data files a manifest lists; throws when it lists none. */
function filesOf(manifest: JsonRecord): string[] {
	const files = manifest.files;
	if (!Array.isArray(files) || !files.every((file) => typeof file === 'string')) {
		throw new Error('The data manifest lists no files');
	}
	return files;
}

/** Collections whose integer keys the database assigns, in the order a push sends the records. */
const DATABASE_KEYED = new Set(['directus_permissions', 'directus_presets']);

/** Reference fields rewritten by `pullFromFreshDatabase`: field to referenced collection. */
const FRESH_REFERENCES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
	directus_access: { role: 'directus_roles', policy: 'directus_policies' },
	directus_permissions: { policy: 'directus_policies' },
	directus_presets: { role: 'directus_roles' },
};

/** Public policy key, the same in every Directus database. */
const PUBLIC_POLICY = 'abf8a154-5b1c-4a46-ac9c-7300570f4f17';

/**
 * Rewrites the data files of `root` as `d6s sync pull` writes them from a
 * database where the committed configuration was pushed after installation:
 * the Administrator role and policy and the access rows of the Administrator
 * role and the Public policy carry the keys the installation gave them, and
 * permissions and presets the integer keys the database assigned in the order
 * of the files. Returns the names of the files it changed.
 */
async function pullFromFreshDatabase(root: string): Promise<string[]> {
	const directory = dataDirectory(root);
	const manifest = await readJson(join(directory, 'metadata.json'));
	const contents = new Map<string, JsonRecord>();
	for (const file of filesOf(manifest)) {
		contents.set(file, await readJson(join(directory, file)));
	}
	const keyMaps = new Map<string, Map<string, unknown>>();
	const fresh = (collection: string, from: unknown, to: unknown): void => {
		const map = keyMaps.get(collection) ?? new Map<string, unknown>();
		map.set(String(from), to);
		keyMaps.set(collection, map);
	};
	const byCollection = (collection: string): JsonRecord[] =>
		[...contents.values()]
			.filter((content) => content.collection === collection)
			.flatMap(recordsOf);
	const administrator = (record: JsonRecord): boolean => record.name === 'Administrator';
	for (const record of byCollection('directus_roles').filter(administrator)) {
		fresh('directus_roles', record.id, randomUUID());
	}
	for (const record of byCollection('directus_policies').filter(administrator)) {
		fresh('directus_policies', record.id, randomUUID());
	}
	const adminPolicies = keyMaps.get('directus_policies') ?? new Map<string, unknown>();
	for (const record of byCollection('directus_access')) {
		if (record.policy === PUBLIC_POLICY || adminPolicies.has(String(record.policy))) {
			fresh('directus_access', record.id, randomUUID());
		}
	}
	for (const collection of DATABASE_KEYED) {
		const keys = byCollection(collection)
			.map((record) => String(record.id))
			.sort();
		for (const [index, key] of keys.entries()) {
			fresh(collection, key, index + 1);
		}
	}
	const changed: string[] = [];
	for (const [file, content] of contents) {
		const collection = String(content.collection);
		const references = FRESH_REFERENCES[collection] ?? {};
		const translate = (target: string, value: unknown): unknown =>
			keyMaps.get(target)?.get(String(value)) ?? value;
		const records = recordsOf(content)
			.map((record) =>
				Object.fromEntries(
					Object.entries(record).map(([field, value]) => {
						const target = field === 'id' ? collection : references[field];
						return [field, target === undefined ? value : translate(target, value)];
					}),
				),
			)
			.sort((a, b) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0));
		const text = `${JSON.stringify({ ...content, records }, null, 2)}\n`;
		if (text !== (await readFile(join(directory, file), 'utf8'))) {
			await writeFile(join(directory, file), text);
			changed.push(file);
		}
	}
	return changed;
}

afterEach(async () => {
	await Promise.all(
		temporaryDirectories
			.splice(0)
			.map((directory) => rm(directory, { recursive: true, force: true })),
	);
});

describe('committed sync files', () => {
	it('assemble into a PostgreSQL snapshot of Directus 12.7.0', async () => {
		const snapshot = await readSchemaSnapshot(syncRoot);
		expect(snapshot.directus).toBe('12.7.0');
		expect(snapshot.vendor).toBe('postgres');
		const collections = snapshot.collections.map((collection) => collection.collection);
		expect(collections).toEqual(
			expect.arrayContaining([
				'profile',
				'site_settings',
				'intro_settings',
				'pages',
				'skill_groups',
				'skills',
				'projects',
				'education',
				'contact_links',
				'legal_sections',
			]),
		);
	});

	it('stay within the 25 collections of the Core tier', async () => {
		const snapshot = await readSchemaSnapshot(syncRoot);
		const userCollections = snapshot.collections.filter(
			(collection) => !String(collection.collection).startsWith('directus_'),
		);
		expect(userCollections.length).toBeLessThanOrEqual(25);
	});

	it('list every schema and data file in their manifests', async () => {
		for (const directory of [schemaDirectory(syncRoot), dataDirectory(syncRoot)]) {
			const manifest = await readJson(join(directory, 'metadata.json'));
			const files = (await readdir(directory)).filter((name) => name !== 'metadata.json').sort();
			expect([...(manifest.files as string[])].sort()).toEqual(files);
		}
	});

	it('leave out the media folders and the environment settings', async () => {
		const files = await readdir(dataDirectory(syncRoot));
		expect(files.some((name) => name.startsWith('directus-folders_'))).toBe(false);
		const settings = await readJson(await dataFile(syncRoot, 'directus-settings_'));
		for (const record of settings.records as Record<string, unknown>[]) {
			for (const key of ENVIRONMENT_SETTINGS) {
				expect(record).not.toHaveProperty(key);
			}
		}
	});

	it('stay within the 5 flows of the Core tier', async () => {
		const flows = await readJson(await dataFile(syncRoot, 'directus-flows_'));
		expect((flows.records as unknown[]).length).toBeLessThanOrEqual(5);
	});

	it('start with an empty id map', async () => {
		expect(await readJson(join(syncRoot, 'directus', 'default', 'id_map.json'))).toEqual({
			formatVersion: 1,
			maps: {},
		});
	});
});

describe('normalisePulledFiles', () => {
	it('removes the folders file and the environment settings, and is idempotent', async () => {
		const root = await temporaryCopy();
		const directory = dataDirectory(root);
		const manifestPath = join(directory, 'metadata.json');
		const manifest = await readJson(manifestPath);
		await writeFile(
			join(directory, 'directus-folders_0000.json'),
			JSON.stringify({
				collection: 'directus_folders',
				primaryKey: 'id',
				records: [{ id: 'x', name: 'Media' }],
			}),
		);
		await writeFile(
			manifestPath,
			JSON.stringify({
				...manifest,
				files: [...(manifest.files as string[]), 'directus-folders_0000.json'],
			}),
		);
		const settingsPath = await dataFile(root, 'directus-settings_');
		const settings = await readJson(settingsPath);
		const [record] = settings.records as Record<string, unknown>[];
		await writeFile(
			settingsPath,
			JSON.stringify({
				...settings,
				records: [
					{
						...record,
						preview_base_url: 'http://localhost:3000/api/preview/x',
						visual_editor_urls: [{ url: 'http://localhost:3000' }],
					},
				],
			}),
		);

		const committed = await readDataCollections(syncRoot);
		expect(await normalisePulledFiles(root, committed)).toEqual({
			removedFiles: ['directus-folders_0000.json'],
		});
		expect(await readdir(directory)).not.toContain('directus-folders_0000.json');
		expect((await readJson(manifestPath)).files).toEqual(manifest.files);
		const normalised = await readFile(settingsPath, 'utf8');
		expect(normalised).toBe(await readFile(await dataFile(syncRoot, 'directus-settings_'), 'utf8'));

		expect(await normalisePulledFiles(root, committed)).toEqual({ removedFiles: [] });
		expect(await readFile(settingsPath, 'utf8')).toBe(normalised);
	});

	it('rejects a data file that does not name its collection', async () => {
		const root = await temporaryCopy();
		await writeFile(await dataFile(root, 'directus-roles_'), JSON.stringify({ records: [] }));
		await expect(normalisePulledFiles(root, [])).rejects.toBeInstanceOf(InvalidSyncFilesError);
	});

	it('writes the committed files back after a pull from a freshly installed database', async () => {
		const root = await temporaryCopy();
		const committed = await readDataCollections(syncRoot);
		const changed = await pullFromFreshDatabase(root);
		expect(changed).toEqual(
			expect.arrayContaining([
				expect.stringMatching(/^directus-access_/u),
				expect.stringMatching(/^directus-permissions_/u),
				expect.stringMatching(/^directus-policies_/u),
				expect.stringMatching(/^directus-roles_/u),
			]),
		);

		expect(await normalisePulledFiles(root, committed)).toEqual({ removedFiles: [] });

		for (const file of await readdir(dataDirectory(syncRoot))) {
			expect(await readFile(join(dataDirectory(root), file), 'utf8'), file).toBe(
				await readFile(join(dataDirectory(syncRoot), file), 'utf8'),
			);
		}
	});
});

describe('readSchemaSnapshot', () => {
	it('rejects a manifest that points outside the schema directory', async () => {
		const root = await temporaryCopy();
		const manifestPath = join(schemaDirectory(root), 'metadata.json');
		const manifest = await readJson(manifestPath);
		await writeFile(
			manifestPath,
			JSON.stringify({ ...manifest, files: ['../../../directus.config.json'] }),
		);
		await expect(readSchemaSnapshot(root)).rejects.toBeInstanceOf(InvalidSyncFilesError);
	});

	it('rejects invalid JSON', async () => {
		const root = await temporaryCopy();
		const manifest = await readJson(join(schemaDirectory(root), 'metadata.json'));
		const [first] = manifest.files as string[];
		await writeFile(join(schemaDirectory(root), first ?? ''), '{');
		await expect(readSchemaSnapshot(root)).rejects.toBeInstanceOf(InvalidSyncFilesError);
	});
});

describe('prepareWorkingCopy', () => {
	it('copies the files and points the runtime profile at the given URL', async () => {
		const workingDirectory = await prepareWorkingCopy(syncRoot, 'http://127.0.0.1:8055');
		temporaryDirectories.push(workingDirectory);
		expect(await readJson(join(workingDirectory, 'directus.config.json'))).toEqual({
			profiles: { [RUNTIME_PROFILE]: { url: 'http://127.0.0.1:8055' } },
			directory: 'directus',
		});
		expect(await readSchemaSnapshot(workingDirectory)).toEqual(await readSchemaSnapshot(syncRoot));
	});
});
