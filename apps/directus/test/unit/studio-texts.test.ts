/**
 * Checks the texts the versioned configuration shows in the Studio: every
 * collection and field label exists in French, every `$t:` key of the
 * project is translated into English and French, help notes render as the
 * plain text they are written as, and the texts of the system records
 * (flow, operation, policies, role, project descriptor) are French.
 */

import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { INTRO_TITLE_MAX_CHARACTERS } from '@jonathan-about/shared/intro';
import { beforeAll, describe, expect, it } from 'vitest';
import {
	dataDirectory,
	readSchemaSnapshot,
	type SchemaSnapshot,
	schemaDirectory,
} from '../../src/runtime/sync-files.ts';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const syncRoot = join(packageRoot, 'sync');

type Row = Readonly<Record<string, unknown>>;

const LANGUAGES = ['en-US', 'fr-FR'] as const;

/** Prefix of the translation keys the project defines; Directus's own keys have none. */
const PROJECT_KEY = /\$t:(ja_[a-z0-9_]+)/g;

/**
 * Characters that make the Studio's Markdown renderer (marked) change a note:
 * HTML tags and entities, code spans, emphasis, links, escapes, and block
 * syntax at the start of a line (headings, quotes, lists). An underscore
 * between two letters or digits, as in a consent type such as
 * `analytics_storage`, cannot open or close emphasis and renders as it is.
 */
const MARKDOWN_SYNTAX =
	/[<>`*[\]\\&]|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])|^\s*(?:#|[-+] |\d+[.)] )/mu;

/** Consent Mode v2 types the website sets to denied before Google Tag Manager loads. */
const CONSENT_TYPES = ['ad_storage', 'analytics_storage', 'ad_user_data', 'ad_personalization'];

function isRecord(value: unknown): value is Row {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function dataRecords(prefix: string): Promise<Row[]> {
	const directory = dataDirectory(syncRoot);
	const file = (await readdir(directory)).find((name) => name.startsWith(prefix));
	if (file === undefined) {
		throw new Error(`No ${prefix} file`);
	}
	const content: unknown = JSON.parse(await readFile(join(directory, file), 'utf8'));
	if (!isRecord(content) || !Array.isArray(content.records)) {
		throw new Error(`${file} has no records`);
	}
	return content.records.filter(isRecord);
}

/** Every file of the versioned configuration, as text. */
async function configurationTexts(): Promise<string[]> {
	const directories = [schemaDirectory(syncRoot), dataDirectory(syncRoot)];
	const texts = await Promise.all(
		directories.map(async (directory) =>
			Promise.all(
				(await readdir(directory))
					.filter((name) => name.endsWith('.json'))
					.map((name) => readFile(join(directory, name), 'utf8')),
			),
		),
	);
	return texts.flat();
}

/** Languages of a `translations` list of a collection or field. */
function translatedLanguages(meta: unknown): string[] {
	if (!isRecord(meta) || !Array.isArray(meta.translations)) {
		return [];
	}
	return meta.translations.filter(isRecord).map((entry) => String(entry.language));
}

/** Fields of a repeater (`list` interface), with their labels. */
function repeaterFields(field: Row): Row[] {
	const meta = field.meta;
	if (!isRecord(meta) || meta.interface !== 'list' || !isRecord(meta.options)) {
		return [];
	}
	const fields = meta.options.fields;
	return Array.isArray(fields) ? fields.filter(isRecord) : [];
}

let snapshot: SchemaSnapshot;
let translations: Row[];

beforeAll(async () => {
	snapshot = await readSchemaSnapshot(syncRoot);
	translations = await dataRecords('directus-translations_');
});

describe('Studio texts of the versioned configuration', () => {
	it('label every collection and every field in English and French', () => {
		const missing: string[] = [];
		for (const collection of snapshot.collections) {
			if (!LANGUAGES.every((language) => translatedLanguages(collection.meta).includes(language))) {
				missing.push(String(collection.collection));
			}
		}
		for (const field of snapshot.fields) {
			const name = `${String(field.collection)}.${String(field.field)}`;
			if (!LANGUAGES.every((language) => translatedLanguages(field.meta).includes(language))) {
				missing.push(name);
			}
			for (const nested of repeaterFields(field)) {
				if (!LANGUAGES.every((language) => translatedLanguages(nested.meta).includes(language))) {
					missing.push(`${name}.${String(nested.field)}`);
				}
			}
		}
		expect(missing).toEqual([]);
	});

	it('name one item of every list in the singular, in English and French', () => {
		const lists = snapshot.collections.filter(
			(collection) =>
				isRecord(collection.meta) &&
				collection.meta.singleton === false &&
				isRecord(collection.schema),
		);
		expect(lists.length).toBeGreaterThan(0);
		const wrong = lists.flatMap((collection) => {
			const meta = isRecord(collection.meta) ? collection.meta : {};
			const entries = Array.isArray(meta.translations) ? meta.translations.filter(isRecord) : [];
			return entries
				.filter(
					(entry) =>
						typeof entry.singular !== 'string' ||
						typeof entry.plural !== 'string' ||
						entry.singular === '' ||
						entry.singular === entry.plural,
				)
				.map((entry) => `${String(collection.collection)} (${String(entry.language)})`);
		});
		expect(wrong).toEqual([]);
	});

	it('translate every project key it uses into English and French', async () => {
		const used = new Set(
			(await configurationTexts()).flatMap((text) =>
				[...text.matchAll(PROJECT_KEY)].map((match) => match[1] ?? ''),
			),
		);
		expect(used.size).toBeGreaterThan(0);
		const missing = [...used].flatMap((key) =>
			LANGUAGES.filter(
				(language) =>
					!translations.some(
						(row) => row.key === key && row.language === language && row.value !== '',
					),
			).map((language) => `${key} (${language})`),
		);
		expect(missing).toEqual([]);
	});

	it('write the project translations as plain text, which the Studio renders unchanged', () => {
		const formatted = translations
			.filter((row) => String(row.key).startsWith('ja_') && MARKDOWN_SYNTAX.test(String(row.value)))
			.map((row) => `${String(row.key)} (${String(row.language)}): ${String(row.value)}`);
		expect(formatted).toEqual([]);
	});

	it('tell in the Tag Manager note how to make every tag wait for consent and fire after it', () => {
		const notes = translations.filter(
			(row) => row.key === 'ja_note_site_settings_gtm_container_id',
		);
		expect(notes.map((row) => row.language).sort()).toEqual([...LANGUAGES]);
		for (const note of notes) {
			const value = String(note.value);
			expect(value).toContain('Require additional consent for tag to fire');
			for (const type of CONSENT_TYPES) {
				expect(value).toContain(type);
			}
			expect(value).toContain('cookie_consent_update');
			expect(value).toContain('DEPLOYMENT.md');
		}
	});

	it('tell in the Tag Manager note which firing option suits the pages the site changes without reloading', () => {
		const notes = translations.filter(
			(row) => row.key === 'ja_note_site_settings_gtm_container_id',
		);
		for (const note of notes) {
			const value = String(note.value);
			expect(value).toMatch(/Google[^,.;]*Once per page/);
			expect(value).toMatch(/Once per event[^,.;]*History Change/);
		}
	});

	it('state the length limit of the intro title where the title and the profile name are edited', () => {
		const keys = [
			'ja_note_intro_settings_title_text',
			'ja_validation_intro_settings_title_text',
			'ja_note_profile_full_name',
		];
		const limit: Readonly<Record<(typeof LANGUAGES)[number], string>> = {
			'en-US': `${INTRO_TITLE_MAX_CHARACTERS} characters`,
			'fr-FR': `${INTRO_TITLE_MAX_CHARACTERS} caractères`,
		};
		for (const key of keys) {
			for (const language of LANGUAGES) {
				const row = translations.find((entry) => entry.key === key && entry.language === language);
				expect(String(row?.value), `${key} (${language})`).toContain(limit[language]);
			}
		}
	});

	it('take the labels of the repeater buttons from translation keys', () => {
		const labels = snapshot.fields.flatMap((field) => {
			const meta = field.meta;
			if (!isRecord(meta) || !isRecord(meta.options) || meta.options.addLabel === undefined) {
				return [];
			}
			return [String(meta.options.addLabel)];
		});
		expect(labels.length).toBeGreaterThan(0);
		for (const label of labels) {
			expect(label).toMatch(/^\$t:ja_[a-z0-9_]+$/);
		}
	});

	it('describe the flow, its operation, the policies and the roles in French', async () => {
		const texts = (rows: Row[], keys: readonly string[]): string[] =>
			rows.flatMap((row) => keys.map((key) => String(row[key])));
		const shown = [
			...texts(await dataRecords('directus-flows_'), ['name', 'description']),
			...texts(await dataRecords('directus-operations_'), ['name']),
			...texts(await dataRecords('directus-policies_'), ['description']),
			...texts(await dataRecords('directus-roles_'), ['description']),
			...texts(await dataRecords('directus-settings_'), ['project_descriptor']),
		].filter((text) => !text.startsWith('$t:'));
		expect(shown.sort()).toEqual(
			[
				'Invalider le cache du site',
				'Demande au site de vider son cache de contenu à chaque modification d’un contenu ou d’un fichier.',
				'Appeler le site',
				'Accès administrateur du compte de service qui applique la configuration versionnée et le contenu initial au démarrage. Le compte est suspendu en dehors du démarrage.',
				'Accès en lecture seule au contenu du site, utilisé par le site au moyen d’un jeton statique.',
				'Rôle du compte de service en lecture seule du site.',
				'Contenu du site',
			].sort(),
		);
	});
});
