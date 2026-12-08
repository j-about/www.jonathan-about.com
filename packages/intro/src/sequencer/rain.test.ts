import { describe, expect, it } from 'vitest';
import {
	activeColumnCount,
	createRainCell,
	createRainColumnState,
	firstDropStart,
	headRow,
	RAIN_HEAD,
	RAIN_RATE_CELLS_PER_S,
	RAIN_RATE_VARIATION,
	RAIN_TRAIL,
	rainCellAt,
	rainFade,
	writeRainColumn,
} from './rain.ts';
import { DESKTOP, PHONE, phaseSpan, seedPlan } from './test-support.ts';

function sample(from: number, to: number, step: number): number[] {
	const times: number[] = [];
	for (let time = from; time < to; time += step) {
		times.push(time);
	}
	return times;
}

describe('rain onset (phase 1)', () => {
	const plan = seedPlan();
	const phase1 = phaseSpan(plan, 1);
	const phase2 = phaseSpan(plan, 2);

	it('starts every column at a random moment of phase 1, from the top edge', () => {
		const starts = Array.from({ length: plan.rain.columns }, (_, column) =>
			firstDropStart(plan.rain, column),
		);
		for (const start of starts) {
			expect(start).toBeGreaterThanOrEqual(phase1.startMs);
			expect(start).toBeLessThan(phase1.endMs);
		}
		expect(new Set(starts.map((start) => Math.round(start))).size).toBeGreaterThan(
			plan.rain.columns * 0.8,
		);
		const column = 3;
		const start = firstDropStart(plan.rain, column);
		expect(headRow(plan.rain, column, plan.rain.dropOffsets[column] ?? 0, start)).toBe(0);
	});

	it('starts from black and reaches full density at the end of phase 1', () => {
		expect(activeColumnCount(plan.rain, 0)).toBe(0);
		const early = activeColumnCount(plan.rain, phase1.startMs + 200);
		const atEnd = activeColumnCount(plan.rain, phase1.endMs);
		const steady = sample(phase2.startMs, phase2.endMs, 100).map((time) =>
			activeColumnCount(plan.rain, time),
		);
		const meanSteady = steady.reduce((total, count) => total + count, 0) / steady.length;
		expect(early).toBeLessThan(plan.rain.columns * 0.2);
		expect(atEnd).toBeGreaterThanOrEqual(meanSteady * 0.9);
	});

	it('leaves some columns idle during full rain', () => {
		const counts = sample(phase2.startMs, phase2.endMs, 50).map((time) =>
			activeColumnCount(plan.rain, time),
		);
		expect(Math.min(...counts)).toBeLessThan(plan.rain.columns);
		expect(Math.max(...counts)).toBeGreaterThan(plan.rain.columns * 0.6);
	});
});

describe('rain motion', () => {
	const plan = seedPlan();

	it('advances each head one whole cell per step at about 24 cells per second', () => {
		for (let column = 0; column < plan.rain.columns; column += 1) {
			const rate = plan.rain.rates[column] ?? 0;
			expect(rate).toBeGreaterThanOrEqual(RAIN_RATE_CELLS_PER_S * (1 - RAIN_RATE_VARIATION));
			expect(rate).toBeLessThanOrEqual(RAIN_RATE_CELLS_PER_S * (1 + RAIN_RATE_VARIATION));
		}
		const column = 7;
		const drop = plan.rain.dropOffsets[column] ?? 0;
		const start = plan.rain.dropStart[drop] ?? 0;
		let previous = headRow(plan.rain, column, drop, start);
		for (let time = start + 1; time < start + 2000; time += 1) {
			const row = headRow(plan.rain, column, drop, time);
			expect(row - previous).toBeGreaterThanOrEqual(0);
			expect(row - previous).toBeLessThanOrEqual(1);
			previous = row;
		}
		const rate = plan.rain.rates[column] ?? 0;
		expect(headRow(plan.rain, column, drop, start + 1000)).toBe(Math.floor(rate));
	});

	it('draws a head on top of a trail that fades towards the tail', () => {
		const phase2 = phaseSpan(plan, 2);
		const time = phase2.startMs + 1500;
		const state = createRainColumnState();
		const cell = createRainCell();
		let checked = false;
		for (let column = 0; column < plan.rain.columns && !checked; column += 1) {
			writeRainColumn(plan.rain, column, time, state);
			const head = state.heads[0] ?? -1;
			if (state.count === 0 || head < 2 || head >= plan.rain.rows) {
				continue;
			}
			rainCellAt(plan.rain, state, column, head, time, 1, cell);
			expect(cell.kind).toBe(RAIN_HEAD);
			rainCellAt(plan.rain, state, column, head - 1, time, 1, cell);
			expect(cell.kind).toBe(RAIN_TRAIL);
			const near = cell.level;
			rainCellAt(plan.rain, state, column, head - 2, time, 1, cell);
			expect(cell.level).toBeLessThan(near);
			checked = true;
		}
		expect(checked).toBe(true);
	});

	it('changes the glyphs inside the trails over time', () => {
		const phase2 = phaseSpan(plan, 2);
		const state = createRainColumnState();
		const cell = createRainCell();
		let changes = 0;
		let samples = 0;
		for (let column = 0; column < plan.rain.columns; column += 1) {
			for (let row = 0; row < plan.rain.rows; row += 1) {
				const first = phase2.startMs + 1000;
				writeRainColumn(plan.rain, column, first, state);
				rainCellAt(plan.rain, state, column, row, first, 1, cell);
				if (cell.kind !== RAIN_TRAIL) {
					continue;
				}
				const glyph = cell.glyph;
				rainCellAt(plan.rain, state, column, row, first + 400, 1, cell);
				samples += 1;
				if (cell.glyph !== glyph) {
					changes += 1;
				}
			}
		}
		expect(samples).toBeGreaterThan(100);
		expect(changes / samples).toBeGreaterThan(0.1);
		expect(changes / samples).toBeLessThan(0.9);
	});
});

describe('rain end (phase 3)', () => {
	const plan = seedPlan();
	const phase3 = phaseSpan(plan, 3);

	it('starts no new drop from the start of phase 3', () => {
		for (const start of plan.rain.dropStart) {
			expect(start).toBeLessThan(phase3.startMs);
		}
	});

	it('fades the trails out between the start of phase 3 and the trail-fade cue', () => {
		const { trailFadeEndMs } = plan.resolved.timeline.cues;
		expect(rainFade(plan.rain, phase3.startMs - 1)).toBe(1);
		expect(rainFade(plan.rain, phase3.startMs)).toBe(1);
		const middle = rainFade(plan.rain, (phase3.startMs + trailFadeEndMs) / 2);
		expect(middle).toBeGreaterThan(0.2);
		expect(middle).toBeLessThan(0.8);
		expect(rainFade(plan.rain, trailFadeEndMs)).toBe(0);
		expect(rainFade(plan.rain, phase3.endMs)).toBe(0);
	});
});

describe('rain determinism and density', () => {
	it('renders the same rain for the same seed and another for another seed', () => {
		const a = seedPlan(DESKTOP, 42);
		const b = seedPlan(DESKTOP, 42);
		const c = seedPlan(DESKTOP, 43);
		expect(Array.from(a.rain.dropStart)).toEqual(Array.from(b.rain.dropStart));
		expect(Array.from(a.rain.dropStart)).not.toEqual(Array.from(c.rain.dropStart));
	});

	it('uses fewer columns on a phone', () => {
		expect(seedPlan(PHONE).rain.columns).toBeLessThan(seedPlan(DESKTOP).rain.columns / 2);
		expect(seedPlan(PHONE).rain.columns).toBeGreaterThanOrEqual(10);
	});
});
