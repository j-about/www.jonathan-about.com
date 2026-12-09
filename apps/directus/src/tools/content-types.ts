/**
 * Renders the TypeScript types of the content model from the versioned
 * Directus schema snapshot and the English custom translations.
 *
 * Mapping:
 * - every collection with a table, outside the `directus_` namespace, becomes
 *   an interface; singletons are declared as objects in `ContentSchema` and
 *   other collections as arrays, which is how `@directus/sdk` tells them apart;
 * - presentation and group fields (`alias` without data) are left out;
 * - many-to-one fields are `id | related item`, one-to-many aliases a list of
 *   them, file fields `id | DirectusFile`, as the SDK expects for relations;
 * - JSON repeaters (`list` interface) become arrays of an item interface built
 *   from the repeater's own field definitions; dropdown choices become unions
 *   of string literals;
 * - nullable columns add `| null`.
 */

import type { SchemaSnapshot } from '../runtime/sync-files.ts';

type UnknownRecord = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is UnknownRecord {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asRecord(value: unknown): UnknownRecord {
	return isRecord(value) ? value : {};
}

function asStringList(value: unknown): string[] {
	return Array.isArray(value)
		? value.filter((item): item is string => typeof item === 'string')
		: [];
}

function pascalCase(identifier: string): string {
	return identifier
		.split(/[_-]/)
		.filter((part) => part !== '')
		.map((part) => part.charAt(0).toUpperCase() + part.slice(1))
		.join('');
}

/** Singular interface name of a collection: `skill_groups` → `SkillGroup`. */
export function interfaceName(collection: string, singleton: boolean): string {
	const name = pascalCase(collection);
	if (singleton) {
		return name;
	}
	if (name.endsWith('ies')) {
		return `${name.slice(0, -3)}y`;
	}
	if (name.endsWith('s') && !name.endsWith('ss')) {
		return name.slice(0, -1);
	}
	return name;
}

function quoteString(value: string): string {
	return `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
}

/** Union of the string literals of a dropdown, or `null` when the field offers no choices. */
function choiceUnion(options: UnknownRecord): string | null {
	const choices = options.choices;
	if (!Array.isArray(choices)) {
		return null;
	}
	const values = choices
		.map((choice) => (isRecord(choice) ? choice.value : undefined))
		.filter((value): value is string => typeof value === 'string');
	return values.length === 0 ? null : values.map(quoteString).join(' | ');
}

function docComment(text: string | undefined, indent: string): string[] {
	if (text === undefined || text.trim() === '') {
		return [];
	}
	return [`${indent}/** ${text.replaceAll('*/', '*\\/').trim()} */`];
}

function scalarType(type: string): string {
	switch (type) {
		case 'integer':
		case 'float':
		case 'decimal':
			return 'number';
		case 'boolean':
			return 'boolean';
		case 'string':
		case 'text':
		case 'uuid':
		case 'hash':
		case 'bigInteger':
		case 'timestamp':
		case 'dateTime':
		case 'date':
		case 'time':
			return 'string';
		default:
			return 'unknown';
	}
}

interface FieldDefinition {
	readonly collection: string;
	readonly field: string;
	readonly type: string;
	readonly meta: UnknownRecord;
	readonly schema: UnknownRecord | null;
}

function readField(value: UnknownRecord): FieldDefinition {
	return {
		collection: String(value.collection),
		field: String(value.field),
		type: String(value.type),
		meta: asRecord(value.meta),
		schema: isRecord(value.schema) ? value.schema : null,
	};
}

interface RelationDefinition {
	readonly collection: string;
	readonly field: string;
	readonly relatedCollection: string | null;
	readonly oneField: string | null;
}

function readRelation(value: UnknownRecord): RelationDefinition {
	const meta = asRecord(value.meta);
	return {
		collection: String(value.collection),
		field: String(value.field),
		relatedCollection:
			typeof value.related_collection === 'string' ? value.related_collection : null,
		oneField: typeof meta.one_field === 'string' ? meta.one_field : null,
	};
}

/** Resolves `$t:` keys against the English custom translations. */
export type Translate = (value: unknown) => string | undefined;

/**
 * Text of a custom translation as the Studio shows it. The Studio reads custom
 * translations as vue-i18n messages, where braces start an interpolation, so
 * a brace shown as such is stored as a literal interpolation: `{'{'}`.
 */
export function translationText(message: string): string {
	return message.replace(/\{'([^']*)'\}/g, '$1');
}

export function createTranslator(
	translations: readonly { key: string; language: string; value: string }[],
): Translate {
	const english = new Map(
		translations
			.filter((entry) => entry.language === 'en-US')
			.map((entry) => [entry.key, translationText(entry.value)]),
	);
	return (value) => {
		if (typeof value !== 'string') {
			return undefined;
		}
		return value.startsWith('$t:') ? english.get(value.slice(3)) : value;
	};
}

function englishLabel(meta: UnknownRecord): string | undefined {
	const translations = meta.translations;
	if (!Array.isArray(translations)) {
		return undefined;
	}
	for (const entry of translations) {
		if (isRecord(entry) && entry.language === 'en-US' && typeof entry.translation === 'string') {
			return entry.translation;
		}
	}
	return undefined;
}

function fieldDescription(meta: UnknownRecord, translate: Translate): string | undefined {
	const label = englishLabel(meta);
	const note = translate(meta.note);
	if (label !== undefined && note !== undefined) {
		return `${label}. ${note}`;
	}
	return note ?? label;
}

interface RepeaterItem {
	readonly name: string;
	readonly lines: string[];
}

function repeaterItem(parent: string, field: FieldDefinition): RepeaterItem | null {
	const options = asRecord(field.meta.options);
	const subFields = options.fields;
	if (field.meta.interface !== 'list' || !Array.isArray(subFields)) {
		return null;
	}
	const name = `${parent}${pascalCase(field.field)}Item`;
	const lines = [`export interface ${name} {`];
	for (const subField of subFields) {
		if (!isRecord(subField)) {
			continue;
		}
		const key = String(subField.field);
		const meta = asRecord(subField.meta);
		const type = choiceUnion(asRecord(meta.options)) ?? scalarType(String(subField.type));
		lines.push(...docComment(englishLabel(meta), '\t'));
		if (meta.required === true) {
			lines.push(`\t${key}: ${type};`);
		} else {
			lines.push(`\t${key}?: ${type} | null;`);
		}
	}
	lines.push('}');
	return { name, lines };
}

interface CollectionModel {
	readonly collection: string;
	readonly singleton: boolean;
	readonly name: string;
	readonly note: string | undefined;
}

export interface RenderInput {
	readonly snapshot: SchemaSnapshot;
	readonly translate: Translate;
	/** Path of the schema files, written in the header for readers of the generated file. */
	readonly source: string;
	/** Command that regenerates the file, written in the header. */
	readonly command: string;
}

export function renderContentTypes(input: RenderInput): string {
	const { snapshot, translate } = input;
	const collections: CollectionModel[] = snapshot.collections
		.filter((definition) => isRecord(definition.schema))
		.map((definition) => {
			const collection = String(definition.collection);
			const meta = asRecord(definition.meta);
			const singleton = meta.singleton === true;
			return {
				collection,
				singleton,
				name: interfaceName(collection, singleton),
				note: translate(meta.note),
			};
		})
		.filter((model) => !model.collection.startsWith('directus_'))
		.sort((left, right) => left.collection.localeCompare(right.collection));

	const names = new Map(collections.map((model) => [model.collection, model.name]));
	const relations = snapshot.relations.map(readRelation);
	const fields = snapshot.fields.map(readField);

	const blocks: string[][] = [];
	for (const model of collections) {
		const lines: string[] = [...docComment(model.note, ''), `export interface ${model.name} {`];
		const extra: string[][] = [];
		const ownFields = fields
			.filter((field) => field.collection === model.collection)
			.sort(
				(left, right) =>
					Number(left.meta.sort ?? Number.MAX_SAFE_INTEGER) -
						Number(right.meta.sort ?? Number.MAX_SAFE_INTEGER) ||
					left.field.localeCompare(right.field),
			);
		for (const field of ownFields) {
			const special = asStringList(field.meta.special);
			let type: string;
			if (field.type === 'alias') {
				if (!special.includes('o2m')) {
					continue;
				}
				const relation = relations.find(
					(candidate) =>
						candidate.relatedCollection === model.collection && candidate.oneField === field.field,
				);
				const related = relation === undefined ? undefined : names.get(relation.collection);
				if (related === undefined) {
					continue;
				}
				type = `(number | ${related})[]`;
			} else {
				const relation = relations.find(
					(candidate) =>
						candidate.collection === model.collection && candidate.field === field.field,
				);
				const scalar = scalarType(field.type);
				if (relation?.relatedCollection === 'directus_files') {
					type = `${scalar} | DirectusFile<ContentSchema>`;
				} else if (relation?.relatedCollection != null && names.has(relation.relatedCollection)) {
					type = `${scalar} | ${String(names.get(relation.relatedCollection))}`;
				} else if (field.type === 'json') {
					const item = repeaterItem(model.name, field);
					if (item === null) {
						type = 'unknown';
					} else {
						extra.push(item.lines);
						type = `${item.name}[]`;
					}
				} else {
					type = choiceUnion(asRecord(field.meta.options)) ?? scalar;
				}
				if (field.schema?.is_nullable === true && field.schema.is_primary_key !== true) {
					type = `${type} | null`;
				}
			}
			lines.push(...docComment(fieldDescription(field.meta, translate), '\t'));
			lines.push(`\t${field.field}: ${type};`);
		}
		lines.push('}');
		blocks.push(lines, ...extra);
	}

	const schemaLines = [
		'/** Schema of the content collections, in the shape `@directus/sdk` expects. */',
		'export interface ContentSchema {',
		...collections.map(
			(model) => `\t${model.collection}: ${model.name}${model.singleton ? '' : '[]'};`,
		),
		'}',
	];
	const singletons = collections
		.filter((model) => model.singleton)
		.map((model) => model.collection);
	const lists = collections.filter((model) => !model.singleton).map((model) => model.collection);
	const constantLines = [
		'/** Singleton collections of the content model. */',
		`export const SINGLETON_COLLECTIONS = [${singletons.map(quoteString).join(', ')}] as const;`,
		'',
		'/** Collections of the content model that hold several items. */',
		`export const LIST_COLLECTIONS = [${lists.map(quoteString).join(', ')}] as const;`,
		'',
		'export type SingletonCollection = (typeof SINGLETON_COLLECTIONS)[number];',
		'export type ListCollection = (typeof LIST_COLLECTIONS)[number];',
		'export type ContentCollection = SingletonCollection | ListCollection;',
	];

	const header = [
		'/**',
		' * Types of the content model, generated from the versioned Directus schema',
		` * (${input.source}) by \`${input.command}\`.`,
		' * The CI fails when this file differs from what the command produces.',
		' */',
		'',
		"import type { DirectusFile } from '@directus/sdk';",
	];
	return `${[header, ...blocks, schemaLines, constantLines].map((block) => block.join('\n')).join('\n\n')}\n`;
}
