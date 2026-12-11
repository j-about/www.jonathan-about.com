/**
 * Checks the maximum lengths of the labels the website keeps on one line
 * against the terminal layout: with what the website draws around it
 * (brackets, the gate's cursor), the longest value the Studio accepts for
 * each label fits the 36 columns of the smallest viewport
 * (`@jonathan-about/shared/terminal`).
 */

import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
	BUTTON_BRACKET_COLUMNS,
	GATE_CONNECT_MAX_LENGTH,
	GATE_CURSOR_COLUMNS,
	SMALLEST_VIEWPORT_COLUMNS,
} from '@jonathan-about/shared/terminal';
import { beforeAll, describe, expect, it } from 'vitest';
import { readSchemaSnapshot, type SchemaSnapshot } from '../../src/runtime/sync-files.ts';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function record(value: unknown): UnknownRecord {
	return isRecord(value) ? value : {};
}

/** Columns between the sound toggle's label and its state (`components/SoundToggle.tsx`). */
const SOUND_STATE_SEPARATOR_COLUMNS = ': '.length;

/** The `_regex` patterns that a validation filter applies to `field`, in its `_and` lists. */
function patternsOf(filter: unknown, field: string): string[] {
	const rule = record(filter);
	if (Array.isArray(rule._and)) {
		return rule._and.flatMap((part: unknown) => patternsOf(part, field));
	}
	const pattern = record(rule[field])._regex;
	return typeof pattern === 'string' ? [pattern] : [];
}

let snapshot: SchemaSnapshot;

beforeAll(async () => {
	snapshot = await readSchemaSnapshot(join(packageRoot, 'sync'));
});

/**
 * Length of the longest value of `collection.field` the Studio accepts: as
 * long as its column at most, and matching every pattern of its validation.
 */
function longestAccepted(collection: string, field: string): number {
	const definition = snapshot.fields.find(
		(entry) => entry.collection === collection && entry.field === field,
	);
	if (definition === undefined) {
		throw new Error(`${collection}.${field} is not in the schema`);
	}
	const maxLength = record(definition.schema).max_length;
	if (typeof maxLength !== 'number') {
		throw new Error(`${collection}.${field} has no maximum length`);
	}
	const patterns = patternsOf(record(definition.meta).validation, field);
	for (let length = maxLength; length > 0; length -= 1) {
		const value = 'x'.repeat(length);
		if (patterns.every((pattern) => new RegExp(pattern).test(value))) {
			return length;
		}
	}
	return 0;
}

describe('labels the website keeps on one line', () => {
	it('fit the gate connect row with its cursor and brackets: 30 characters, 31 refused', () => {
		const longest = longestAccepted('site_settings', 'ui_gate_connect');
		expect(longest).toBe(GATE_CONNECT_MAX_LENGTH);
		expect(GATE_CURSOR_COLUMNS + BUTTON_BRACKET_COLUMNS + longest).toBeLessThanOrEqual(
			SMALLEST_VIEWPORT_COLUMNS,
		);
	});

	it('fit the gate controls and the status bar, brackets and the sound state included', () => {
		const sound =
			BUTTON_BRACKET_COLUMNS +
			longestAccepted('site_settings', 'ui_sound') +
			SOUND_STATE_SEPARATOR_COLUMNS +
			Math.max(
				longestAccepted('site_settings', 'ui_sound_on'),
				longestAccepted('site_settings', 'ui_sound_off'),
			);
		const rows: Record<string, number> = {
			'Skip intro': longestAccepted('site_settings', 'ui_skip_intro'),
			'sound toggle': sound,
			...Object.fromEntries(
				['ui_previous', 'ui_next', 'ui_replay', 'ui_legal', 'ui_cookie_settings', 'ui_help'].map(
					(field) => [field, BUTTON_BRACKET_COLUMNS + longestAccepted('site_settings', field)],
				),
			),
			menu: BUTTON_BRACKET_COLUMNS + longestAccepted('pages', 'command_label'),
		};
		const tooWide = Object.entries(rows).filter(
			([, columns]) => columns > SMALLEST_VIEWPORT_COLUMNS,
		);
		expect(tooWide).toEqual([]);
	});
});
