/**
 * The longest title the Studio accepts in `intro_settings.title_text`, read
 * from the versioned schema of `apps/directus`, keeps the letters of the
 * one-line title at least as large as the smallest text of the intro on the
 * smallest supported viewport, and one more character takes them below.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { INTRO_TITLE_MAX_CHARACTERS } from '@jonathan-about/shared/intro';
import { NARROW_FONT_SIZE_PX, SMALLEST_VIEWPORT } from '@jonathan-about/shared/terminal';
import { describe, expect, it } from 'vitest';
import { resolveContent } from '../src/content.ts';
import { deviceProfile, type Viewport } from '../src/device.ts';
import { SEED_CONTENT } from '../src/fixtures/seed-content.ts';
import { computeLayout, TERMINAL_FONT_MIN_PX } from '../src/layout.ts';

const SCHEMA_DIRECTORY = new URL(
	'../../../apps/directus/sync/directus/default/schema/',
	import.meta.url,
);

type UnknownRecord = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is UnknownRecord {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The `title_text` field of the versioned `intro_settings` schema. */
function titleTextField(): UnknownRecord {
	const file = readdirSync(SCHEMA_DIRECTORY).find((name) => name.startsWith('intro-settings_'));
	if (file === undefined) {
		throw new Error('The schema has no intro_settings file.');
	}
	const snapshot: unknown = JSON.parse(readFileSync(new URL(file, SCHEMA_DIRECTORY), 'utf8'));
	const fields = isRecord(snapshot) && Array.isArray(snapshot.fields) ? snapshot.fields : [];
	const field = fields.find(
		(candidate: unknown) => isRecord(candidate) && candidate.field === 'title_text',
	);
	if (!isRecord(field)) {
		throw new Error('The intro_settings schema has no title_text field.');
	}
	return field;
}

/**
 * Whether `value` passes a Directus validation filter on `field`, for the
 * operators a text field uses: `_regex` compiles its pattern as Directus
 * does and accepts only strings.
 */
function passes(filter: unknown, field: string, value: string | null): boolean {
	if (!isRecord(filter)) {
		throw new Error('A validation rule is not an object.');
	}
	if (Array.isArray(filter._and)) {
		return filter._and.every((rule: unknown) => passes(rule, field, value));
	}
	if (Array.isArray(filter._or)) {
		return filter._or.some((rule: unknown) => passes(rule, field, value));
	}
	const operators = filter[field];
	if (!isRecord(operators)) {
		throw new Error(`A validation rule does not apply to ${field}.`);
	}
	return Object.entries(operators).every(([operator, operand]) => {
		switch (operator) {
			case '_null':
				return (value === null) === operand;
			case '_empty':
				return (value === '') === operand;
			case '_regex': {
				const pattern = String(operand);
				const wrapped = pattern.startsWith('/') && pattern.endsWith('/');
				return value !== null && new RegExp(wrapped ? pattern.slice(1, -1) : pattern).test(value);
			}
			default:
				throw new Error(`Unexpected validation operator ${operator}.`);
		}
	});
}

/** Whether the Studio stores `value` in `title_text`: its column length, then its validation. */
function studioAccepts(field: UnknownRecord, value: string): boolean {
	const schema = isRecord(field.schema) ? field.schema : {};
	const meta = isRecord(field.meta) ? field.meta : {};
	const maxLength = typeof schema.max_length === 'number' ? schema.max_length : Infinity;
	if (Array.from(value).length > maxLength) {
		return false;
	}
	return meta.validation === null || passes(meta.validation, 'title_text', value);
}

function phone(width: number, height: number, hardwareConcurrency: number): Viewport {
	return {
		width,
		height,
		devicePixelRatio: 2,
		coarsePointer: true,
		hardwareConcurrency,
		deviceMemory: 4,
	};
}

/** The smallest supported viewport, as a phone and as a low-end device. */
const SMALLEST: readonly Viewport[] = [
	phone(SMALLEST_VIEWPORT.width, SMALLEST_VIEWPORT.height, 6),
	phone(SMALLEST_VIEWPORT.width, SMALLEST_VIEWPORT.height, 2),
];

/** Larger screens, on which the letters of the same title can only be larger. */
const LARGER: readonly Viewport[] = [
	phone(360, 740, 6),
	phone(390, 844, 6),
	{
		width: 1280,
		height: 720,
		devicePixelRatio: 1,
		coarsePointer: false,
		hardwareConcurrency: 8,
		deviceMemory: 8,
	},
];

/** Em size of the title letters, in CSS px. */
function letterSize(title: string, viewport: Viewport): number {
	const resolved = resolveContent({ ...SEED_CONTENT, title });
	return computeLayout(viewport, deviceProfile(viewport), resolved).title.em;
}

/**
 * Titles of `length` characters that take the most cells: a single word,
 * two words, and one-letter words, each space between words counted.
 */
function widestTitles(length: number): string[] {
	const half = Math.floor(length / 2);
	const twoWords = `${'W'.repeat(half)} ${'W'.repeat(Math.max(0, length - half - 1))}`;
	const letters = Array.from({ length }, (_, index) => (index % 2 === 0 ? 'M' : ' ')).join('');
	return ['W'.repeat(length), twoWords, letters.trimEnd().padEnd(length, 'M')];
}

describe('title length limit of the Studio', () => {
	const field = titleTextField();
	const accepted = Array.from({ length: 61 }, (_, length) =>
		studioAccepts(field, 'W'.repeat(length)),
	);
	const longest = accepted.lastIndexOf(true);

	it('accepts every title up to its maximum and none longer, and an empty field', () => {
		expect(longest).toBeGreaterThan(0);
		expect(accepted.slice(0, longest + 1).every(Boolean)).toBe(true);
		expect(accepted.slice(longest + 1).some(Boolean)).toBe(false);
		const meta = isRecord(field.meta) ? field.meta : {};
		expect(passes(meta.validation, 'title_text', null)).toBe(true);
	});

	it('is the maximum the Studio preview and the documentation state', () => {
		expect(longest).toBe(INTRO_TITLE_MAX_CHARACTERS);
	});

	it('measures the letters against the text size of the terminal on the narrowest screens', () => {
		expect(TERMINAL_FONT_MIN_PX).toBe(NARROW_FONT_SIZE_PX);
	});

	it('keeps the letters of the longest accepted title at the smallest text size at 320 × 568', () => {
		for (const viewport of SMALLEST) {
			for (const title of widestTitles(longest)) {
				expect(Array.from(title)).toHaveLength(longest);
				expect(letterSize(title, viewport), title).toBeGreaterThanOrEqual(TERMINAL_FONT_MIN_PX);
			}
		}
	});

	it('takes the letters below the smallest text size at 320 × 568 with one more character', () => {
		for (const viewport of SMALLEST) {
			for (const title of widestTitles(longest + 1)) {
				expect(letterSize(title, viewport), title).toBeLessThan(TERMINAL_FONT_MIN_PX);
			}
		}
	});

	it('keeps the letters of the longest accepted title at the smallest text size on larger screens', () => {
		for (const viewport of LARGER) {
			for (const title of widestTitles(longest)) {
				expect(letterSize(title, viewport), title).toBeGreaterThanOrEqual(TERMINAL_FONT_MIN_PX);
			}
		}
	});
});
