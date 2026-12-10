import { advanceEm, terminalFont } from '@jonathan-about/fonts';
import { describe, expect, it } from 'vitest';
import { resolveContent } from './content.ts';
import { deviceProfile, type Viewport } from './device.ts';
import { SEED_CONTENT } from './fixtures/seed-content.ts';
import { computeLayout, TERMINAL_FONT_MIN_PX } from './layout.ts';

function phone(width: number, height: number): Viewport {
	return {
		width,
		height,
		devicePixelRatio: 3,
		coarsePointer: true,
		hardwareConcurrency: 6,
		deviceMemory: 4,
	};
}

/** Phones from the smallest supported viewport to the phone of the reference screenshots. */
const PHONES: readonly Viewport[] = [
	phone(320, 568),
	phone(360, 740),
	phone(375, 667),
	phone(390, 844),
];

describe('title layout on phones', () => {
	const resolved = resolveContent(SEED_CONTENT);

	for (const viewport of PHONES) {
		describe(`${viewport.width} × ${viewport.height}`, () => {
			const layout = computeLayout(viewport, deviceProfile(viewport), resolved);
			const { letters, cellWidth: pitch, em } = layout.title;
			const xs = letters.map((letter) => letter.x);

			it('sets the whole name on one line', () => {
				expect(letters.map((letter) => letter.char).join('')).toBe('JONATHANABOUT');
				expect(new Set(letters.map((letter) => letter.y)).size).toBe(1);
				expect(new Set(letters.map((letter) => letter.rainRow)).size).toBe(1);
			});

			it('keeps one empty cell between letters and three between words', () => {
				const gaps = xs.slice(1).map((x, index) => (x - (xs[index] ?? 0)) / pitch);
				const expected = [2, 2, 2, 2, 2, 2, 2, 4, 2, 2, 2, 2];
				expect(gaps).toHaveLength(expected.length);
				gaps.forEach((gap, index) => {
					expect(gap).toBeCloseTo(expected[index] ?? 0, 6);
				});
			});

			it('centres the name in the frame and keeps it inside', () => {
				const left = (xs[0] ?? 0) - pitch / 2;
				const right = (xs.at(-1) ?? 0) + pitch / 2;
				expect(left).toBeGreaterThanOrEqual(0);
				expect(right).toBeLessThanOrEqual(viewport.width);
				expect((left + right) / 2).toBeCloseTo(viewport.width / 2, 6);
				expect(Math.abs((letters[0]?.y ?? 0) - viewport.height / 2)).toBeLessThanOrEqual(
					layout.rain.cellHeight,
				);
			});

			it('draws the letters at least as large as the smallest boot message text', () => {
				expect(em).toBeGreaterThanOrEqual(TERMINAL_FONT_MIN_PX);
				expect(em * advanceEm(terminalFont.metrics)).toBeCloseTo(pitch, 6);
			});

			it('masks the rain cell under each letter, inside the rain grid', () => {
				for (const letter of letters) {
					expect(letter.rainColumn).toBeGreaterThanOrEqual(0);
					expect(letter.rainColumn).toBeLessThan(layout.rain.columns);
					const columnX = layout.rain.firstColumnX + letter.rainColumn * layout.rain.columnPitch;
					expect(Math.abs(letter.x - columnX)).toBeLessThanOrEqual(layout.rain.columnPitch / 2);
					expect(letter.rainRow).toBe(Math.floor(letter.y / layout.rain.cellHeight));
				}
			});
		});
	}
});
