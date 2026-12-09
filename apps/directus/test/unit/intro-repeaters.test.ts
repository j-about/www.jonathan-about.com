/**
 * Checks that the two repeaters of `intro_settings` (boot messages and phase 6
 * cuts) carry, in the Studio inputs, the bounds the `intro-validation` hook
 * enforces on save, that a refused save has a message to show, and that the
 * seed follows the same rules.
 */

import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
	BOOT_MESSAGE_LIMITS,
	bootMessagesProblems,
	type IntegerRange,
	PHASE6_CUT_LIMITS,
	phase6CutsProblems,
} from '@jonathan-about/shared/intro';
import { beforeAll, describe, expect, it } from 'vitest';
import { readSeedContent, type SeedContent } from '../../src/runtime/seed.ts';
import { readSchemaSnapshot, type SchemaSnapshot } from '../../src/runtime/sync-files.ts';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

type Row = Readonly<Record<string, unknown>>;

function isRow(value: unknown): value is Row {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function record(value: unknown): Row {
	return isRow(value) ? value : {};
}

let snapshot: SchemaSnapshot;
let content: SeedContent;

function repeaterMeta(field: string): Row {
	const definition = snapshot.fields.find(
		(entry) => entry.collection === 'intro_settings' && entry.field === field,
	);
	return record(definition?.meta);
}

function subField(field: string, name: string): Row {
	const fields = record(repeaterMeta(field).options).fields;
	const entry = Array.isArray(fields) ? fields.find((item) => record(item).field === name) : null;
	return record(entry);
}

function inputRange(field: string, name: string): IntegerRange | null {
	const options = record(record(subField(field, name).meta).options);
	return typeof options.min === 'number' && typeof options.max === 'number'
		? { min: options.min, max: options.max }
		: null;
}

beforeAll(async () => {
	snapshot = await readSchemaSnapshot(join(packageRoot, 'sync'));
	content = await readSeedContent(join(packageRoot, 'seed'));
});

describe('intro_settings repeaters', () => {
	it('bound the Studio inputs as the save does', () => {
		expect(record(subField('boot_messages', 'text').schema).max_length).toBe(
			BOOT_MESSAGE_LIMITS.textMaxCharacters,
		);
		expect(inputRange('boot_messages', 'char_interval_ms')).toEqual(
			BOOT_MESSAGE_LIMITS.charIntervalMs,
		);
		expect(inputRange('boot_messages', 'hold_ms')).toEqual(BOOT_MESSAGE_LIMITS.holdMs);
		expect(inputRange('phase6_cuts', 'offset_ms')).toEqual(PHASE6_CUT_LIMITS.offsetMs);
	});

	it.each(['boot_messages', 'phase6_cuts'])(
		'give %s a validation message to show when a save is refused',
		(field) => {
			expect(repeaterMeta(field).validation_message).toBe(
				`$t:ja_validation_intro_settings_${field}`,
			);
		},
	);

	it('are seeded within their rules', () => {
		expect(bootMessagesProblems(content.intro_settings.boot_messages)).toEqual([]);
		expect(phase6CutsProblems(content.intro_settings.phase6_cuts)).toEqual([]);
	});
});
