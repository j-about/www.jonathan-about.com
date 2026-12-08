import { describe, expect, it } from 'vitest';
import { DESKTOP, phaseSpan, seedPlan } from './test-support.ts';
import {
	LETTER_HIDDEN,
	LETTER_RESIDUAL,
	LETTER_SHOWN,
	letterStateAt,
	letterToggleTimes,
	residualIntensity,
} from './title.ts';

describe('title letters (phase 3)', () => {
	const plan = seedPlan();
	const { cues } = plan.resolved.timeline;
	const phase3 = phaseSpan(plan, 3);
	const letters = Array.from({ length: plan.title.count }, (_, index) => index);

	it('has one cell per letter of the name', () => {
		expect(plan.title.count).toBe('JONATHANABOUT'.length);
		expect(plan.layout.title.letters.map((letter) => letter.char).join('')).toBe('JONATHANABOUT');
	});

	it('lets letters flicker in one by one between the letters-in cues', () => {
		const starts = letters.map((letter) => plan.title.flickerStart[letter] ?? 0);
		const ins = letters.map((letter) => plan.title.inTime[letter] ?? 0);
		expect(Math.min(...starts)).toBe(cues.lettersInStartMs);
		expect(Math.max(...ins)).toBe(cues.lettersInEndMs);
		for (const time of ins) {
			expect(time).toBeGreaterThan(cues.lettersInStartMs);
			expect(time).toBeLessThanOrEqual(cues.lettersInEndMs);
		}
		expect(new Set(starts).size).toBe(letters.length);
	});

	it('shows the glyphs left by the rain before the letters', () => {
		for (const letter of letters) {
			expect(letterStateAt(plan.title, letter, phase3.startMs - 1)).toBe(LETTER_HIDDEN);
			expect(letterStateAt(plan.title, letter, phase3.startMs)).toBe(LETTER_RESIDUAL);
		}
		expect(residualIntensity(plan.title, phase3.startMs)).toBe(0);
		expect(residualIntensity(plan.title, phase3.startMs + 400)).toBeGreaterThan(0.5);
	});

	it('holds the complete name, then drops the letters out one by one', () => {
		for (const letter of letters) {
			expect(letterStateAt(plan.title, letter, cues.lettersInEndMs)).toBe(LETTER_SHOWN);
			expect(letterStateAt(plan.title, letter, cues.lettersInEndMs + 200)).toBe(LETTER_SHOWN);
			expect(letterStateAt(plan.title, letter, cues.lettersOutStartMs - 1)).toBe(LETTER_SHOWN);
			expect(letterStateAt(plan.title, letter, cues.lettersOutEndMs)).toBe(LETTER_HIDDEN);
		}
		const outs = letters.map((letter) => plan.title.outTime[letter] ?? 0);
		expect(Math.min(...outs)).toBe(cues.lettersOutStartMs);
		expect(Math.max(...outs)).toBe(cues.lettersOutEndMs);
		expect(new Set(outs).size).toBe(letters.length);
		const middle = (cues.lettersOutStartMs + cues.lettersOutEndMs) / 2;
		const shown = letters.filter(
			(letter) => letterStateAt(plan.title, letter, middle) === LETTER_SHOWN,
		);
		expect(shown.length).toBeGreaterThan(0);
		expect(shown.length).toBeLessThan(letters.length);
	});

	it('orders the letters at random, the same way for the same seed', () => {
		const order = (seed: number): number[] => {
			const other = seedPlan(DESKTOP, seed);
			return letters
				.slice()
				.sort((a, b) => (other.title.flickerStart[a] ?? 0) - (other.title.flickerStart[b] ?? 0));
		};
		expect(order(5)).toEqual(order(5));
		expect(order(5)).not.toEqual(order(6));
		expect(order(5)).not.toEqual(letters);
	});

	it('throttles the flicker: three toggles per letter, at least 120 ms apart', () => {
		for (const letter of letters) {
			const toggles = letterToggleTimes(plan.title, letter);
			const flicker = toggles.slice(1, 4);
			for (let index = 1; index < flicker.length; index += 1) {
				expect((flicker[index] ?? 0) - (flicker[index - 1] ?? 0)).toBeGreaterThanOrEqual(120);
			}
			for (const start of toggles) {
				const inWindow = toggles.filter((time) => time >= start && time < start + 1000);
				expect(inWindow.length).toBeLessThanOrEqual(4);
			}
		}
	});
});

describe('title layout', () => {
	it('sets the name in capitals with one empty cell between letters and three between words', () => {
		const plan = seedPlan();
		const xs = plan.layout.title.letters.map((letter) => letter.x);
		const pitch = plan.layout.title.cellWidth;
		expect((xs[1] ?? 0) - (xs[0] ?? 0)).toBeCloseTo(2 * pitch, 6);
		expect((xs[8] ?? 0) - (xs[7] ?? 0)).toBeCloseTo(4 * pitch, 6);
		const left = (xs[0] ?? 0) - pitch / 2;
		const right = (xs.at(-1) ?? 0) + pitch / 2;
		expect(Math.abs((left + right) / 2 - DESKTOP.width / 2)).toBeLessThanOrEqual(pitch);
		for (const letter of plan.layout.title.letters) {
			expect(Math.abs(letter.y - DESKTOP.height / 2)).toBeLessThanOrEqual(
				plan.layout.rain.cellHeight,
			);
		}
	});

	it('aligns the letters on rain cells when the name fits at the rain pitch', () => {
		const plan = seedPlan();
		expect(plan.layout.title.cellWidth).toBe(plan.layout.rain.columnPitch);
		for (const letter of plan.layout.title.letters) {
			const columnX =
				plan.layout.rain.firstColumnX + letter.rainColumn * plan.layout.rain.columnPitch;
			expect(letter.x).toBeCloseTo(columnX, 6);
		}
	});
});
