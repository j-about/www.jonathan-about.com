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

		expect(await normalisePulledFiles(root)).toEqual({
			removedFiles: ['directus-folders_0000.json'],
		});
		expect(await readdir(directory)).not.toContain('directus-folders_0000.json');
		expect((await readJson(manifestPath)).files).toEqual(manifest.files);
		const normalised = await readFile(settingsPath, 'utf8');
		expect(normalised).toBe(await readFile(await dataFile(syncRoot, 'directus-settings_'), 'utf8'));

		expect(await normalisePulledFiles(root)).toEqual({ removedFiles: [] });
		expect(await readFile(settingsPath, 'utf8')).toBe(normalised);
	});

	it('rejects a data file that does not name its collection', async () => {
		const root = await temporaryCopy();
		await writeFile(await dataFile(root, 'directus-roles_'), JSON.stringify({ records: [] }));
		await expect(normalisePulledFiles(root)).rejects.toBeInstanceOf(InvalidSyncFilesError);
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
