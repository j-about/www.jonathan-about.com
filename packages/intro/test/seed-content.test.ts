/**
 * The fixture of the tests, the harness and the reference screenshots holds
 * the intro content the website derives from the Directus content seed.
 */
import { readFileSync } from 'node:fs';
import { type IntroTimingContent, introTimingFromContent } from '@jonathan-about/shared/intro';
import { describe, expect, it } from 'vitest';
import { SEED_CONTENT } from '../src/fixtures/seed-content.ts';

interface SeedFile {
	readonly profile: { readonly full_name: string; readonly phone: string };
	readonly intro_settings: IntroTimingContent & {
		readonly title_text: string | null;
		readonly traced_number: string | null;
		readonly dive_digit_index: number | null;
	};
}

const seed = JSON.parse(
	readFileSync(new URL('../../../apps/directus/seed/content.json', import.meta.url), 'utf8'),
) as SeedFile;

function digits(text: string): string {
	return text.replace(/\D/g, '');
}

describe('SEED_CONTENT', () => {
	it('has the timing of the seeded intro settings', () => {
		expect(SEED_CONTENT.timing).toEqual(introTimingFromContent(seed.intro_settings));
	});

	it('falls back to the profile name in capitals for the title', () => {
		expect(seed.intro_settings.title_text).toBeNull();
		expect(SEED_CONTENT.title).toBe(seed.profile.full_name.toUpperCase());
	});

	it('falls back to the profile phone for the traced number and to its last digit for the dive', () => {
		expect(seed.intro_settings.traced_number).toBeNull();
		expect(seed.intro_settings.dive_digit_index).toBeNull();
		expect(SEED_CONTENT.tracedNumber.startsWith('+')).toBe(true);
		expect(digits(SEED_CONTENT.tracedNumber)).toBe(digits(seed.profile.phone));
		expect(SEED_CONTENT.diveDigitIndex).toBe(digits(seed.profile.phone).length - 1);
	});
});
