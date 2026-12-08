/**
 * Checks the content seed against the versioned schema, with the rules the
 * Studio enforces: required fields, column lengths, validation filters,
 * dropdown choices and the bounds and fields of the repeaters. A seed that
 * passes imports without a validation error and stays editable as is.
 */

import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeIntroTimeline, introTimingFromContent } from '@jonathan-about/shared/intro';
import { beforeAll, describe, expect, it } from 'vitest';
import { readSeedContent, type SeedContent } from '../../src/runtime/seed.ts';
import { readSchemaSnapshot, type SchemaSnapshot } from '../../src/runtime/sync-files.ts';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

type UnknownRecord = Record<string, unknown>;

interface FieldRule {
	readonly field: string;
	readonly type: string;
	readonly required: boolean;
	readonly maxLength: number | null;
	readonly validation: unknown;
	readonly choices: readonly unknown[] | null;
	readonly min: number | null;
	readonly max: number | null;
	readonly repeaterFields: readonly FieldRule[] | null;
}

function isRecord(value: unknown): value is UnknownRecord {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function record(value: unknown): UnknownRecord {
	return isRecord(value) ? value : {};
}

function numberOrNull(value: unknown): number | null {
	return typeof value === 'number' ? value : null;
}

function toRule(definition: UnknownRecord): FieldRule {
	const meta = record(definition.meta);
	const schema = record(definition.schema);
	const options = record(meta.options);
	const choices = Array.isArray(options.choices)
		? options.choices.map((choice: unknown) => record(choice).value)
		: null;
	const nested = meta.interface === 'list' && Array.isArray(options.fields) ? options.fields : null;
	return {
		field: String(definition.field),
		type: String(definition.type ?? meta.type),
		required: meta.required === true,
		maxLength: numberOrNull(schema.max_length),
		validation: meta.validation ?? null,
		choices,
		min: numberOrNull(options.min),
		max: numberOrNull(options.max),
		repeaterFields: nested === null ? null : nested.map((item: unknown) => toRule(record(item))),
	};
}

function isEmpty(value: unknown): boolean {
	return (
		value === null ||
		value === undefined ||
		value === '' ||
		(Array.isArray(value) && value.length === 0) ||
		(isRecord(value) && Object.keys(value).length === 0)
	);
}

/** Evaluates the subset of Directus filter operators used by the field validations. */
function matches(filter: unknown, item: UnknownRecord): boolean {
	const rule = record(filter);
	if (Array.isArray(rule._and)) {
		return rule._and.every((part: unknown) => matches(part, item));
	}
	if (Array.isArray(rule._or)) {
		return rule._or.some((part: unknown) => matches(part, item));
	}
	return Object.entries(rule).every(([field, operators]) => {
		const value = item[field];
		return Object.entries(record(operators)).every(([operator, operand]) => {
			switch (operator) {
				case '_null':
					return (value === null || value === undefined) === operand;
				case '_empty':
					return isEmpty(value) === operand;
				case '_nempty':
					return !isEmpty(value) === operand;
				case '_regex':
					return typeof value === 'string' && new RegExp(String(operand)).test(value);
				case '_gte':
					return typeof value === 'number' && value >= Number(operand);
				case '_lte':
					return typeof value === 'number' && value <= Number(operand);
				default:
					throw new Error(`Unsupported validation operator ${operator} on ${field}`);
			}
		});
	});
}

/** Returns the violations of one item against the rules of its collection. */
function violations(
	where: string,
	item: UnknownRecord,
	rules: readonly FieldRule[],
	ignored: ReadonlySet<string>,
): string[] {
	const problems: string[] = [];
	const known = new Set(rules.map((rule) => rule.field));
	for (const key of Object.keys(item)) {
		if (!known.has(key) && !ignored.has(key)) {
			problems.push(`${where}.${key} is not a field of the schema`);
		}
	}
	for (const rule of rules) {
		if (ignored.has(rule.field) || rule.type === 'alias') {
			continue;
		}
		const value = item[rule.field];
		const label = `${where}.${rule.field}`;
		if (rule.required && isEmpty(value)) {
			problems.push(`${label} is required`);
			continue;
		}
		if (isEmpty(value)) {
			continue;
		}
		if (rule.maxLength !== null && typeof value === 'string' && value.length > rule.maxLength) {
			problems.push(`${label} is longer than ${String(rule.maxLength)} characters`);
		}
		if (rule.choices !== null && !rule.choices.includes(value)) {
			problems.push(`${label} is not one of the choices`);
		}
		if (rule.min !== null && typeof value === 'number' && value < rule.min) {
			problems.push(`${label} is below ${String(rule.min)}`);
		}
		if (rule.max !== null && typeof value === 'number' && value > rule.max) {
			problems.push(`${label} is above ${String(rule.max)}`);
		}
		if (rule.validation !== null && !matches(rule.validation, item)) {
			problems.push(`${label} fails its validation`);
		}
		if (rule.repeaterFields !== null) {
			if (!Array.isArray(value)) {
				problems.push(`${label} must be a list`);
				continue;
			}
			value.forEach((entry: unknown, index) => {
				problems.push(
					...violations(
						`${label}[${String(index)}]`,
						record(entry),
						rule.repeaterFields ?? [],
						new Set(),
					),
				);
			});
		}
	}
	return problems;
}

/** Keys set by Directus itself or by the import rather than by the seed. */
const GENERATED = new Set(['id', 'date_created', 'date_updated', 'user_created', 'user_updated']);

let snapshot: SchemaSnapshot;
let content: SeedContent;

function rulesOf(collection: string): FieldRule[] {
	const rules = snapshot.fields
		.filter((field) => field.collection === collection)
		.map((field) => toRule(field));
	expect(rules.length, `${collection} has fields in the schema`).toBeGreaterThan(0);
	return rules;
}

beforeAll(async () => {
	snapshot = await readSchemaSnapshot(join(packageRoot, 'sync'));
	content = await readSeedContent(join(packageRoot, 'seed'));
});

describe('content seed', () => {
	it.each([
		['profile', new Set<string>()],
		['site_settings', new Set(['default_share_image'])],
		['intro_settings', new Set<string>()],
	] as const)('fills the %s singleton validly', (collection, ignored) => {
		const item = content[collection] as unknown as UnknownRecord;
		expect(
			violations(collection, item, rulesOf(collection), new Set([...GENERATED, ...ignored])),
		).toEqual([]);
	});

	it.each([
		['pages', new Set(['share_image'])],
		['projects', new Set<string>()],
		['education', new Set<string>()],
		['contact_links', new Set<string>()],
		['legal_sections', new Set<string>()],
		['skill_groups', new Set<string>()],
	] as const)('fills the %s collection validly', (collection, ignored) => {
		const rules = rulesOf(collection);
		const items = content[collection] as unknown as UnknownRecord[];
		expect(items.length).toBeGreaterThan(0);
		const problems = items.flatMap((item, index) =>
			violations(
				`${collection}[${String(index)}]`,
				item,
				rules,
				new Set([...GENERATED, ...ignored]),
			),
		);
		expect(problems).toEqual([]);
	});

	it('fills the skills of every group validly', () => {
		const rules = rulesOf('skills');
		const problems = content.skill_groups.flatMap((group, groupIndex) =>
			group.skills.flatMap((skill, index) =>
				violations(
					`skill_groups[${String(groupIndex)}].skills[${String(index)}]`,
					skill as unknown as UnknownRecord,
					rules,
					new Set([...GENERATED, 'skill_group']),
				),
			),
		);
		expect(problems).toEqual([]);
	});

	it('gives the pages unique routes and commands, including the six routes of the site', () => {
		const routes = content.pages.map((page) => page.route);
		expect(new Set(routes).size).toBe(routes.length);
		expect([...routes].sort()).toEqual([
			'/',
			'/contact',
			'/education',
			'/legal',
			'/projects',
			'/skills',
		]);
		const commands = content.pages.map((page) => page.command_label);
		expect(new Set(commands).size).toBe(commands.length);
	});

	it('gives the projects and the legal sections unique slugs', () => {
		for (const items of [content.projects, content.legal_sections]) {
			const slugs = items.map((item) => item.slug);
			expect(new Set(slugs).size).toBe(slugs.length);
		}
	});

	it('describes an intro timeline the website accepts', () => {
		expect(() =>
			computeIntroTimeline(introTimingFromContent(content.intro_settings)),
		).not.toThrow();
	});

	it('keeps the ASCII logo exactly as supplied', () => {
		const [project] = content.projects;
		expect(project?.slug).toBe('suretbon');
		expect(
			createHash('sha256')
				.update(project?.ascii_logo ?? '')
				.digest('hex'),
		).toBe('41e1c1e12a1f3837f25679a8e1c391bd6e9652eb513968728ca9d4f7b5b555dd');
	});
});
