import { describe, expect, it } from 'vitest';
import { dbToGain, gainToDb, partialsRms, softLimit, softLimiterCurve } from './levels.ts';

describe('decibel conversions', () => {
	it('converts both ways', () => {
		expect(dbToGain(0)).toBe(1);
		expect(dbToGain(-20)).toBeCloseTo(0.1, 12);
		expect(gainToDb(0.5)).toBeCloseTo(-6.0206, 4);
		expect(gainToDb(dbToGain(-30))).toBeCloseTo(-30, 12);
		expect(gainToDb(0)).toBe(Number.NEGATIVE_INFINITY);
	});
});

describe('partialsRms', () => {
	it('is the RMS of a sum of sines', () => {
		expect(partialsRms([1])).toBeCloseTo(Math.SQRT1_2, 12);
		expect(partialsRms([1, 1])).toBeCloseTo(1, 12);
		expect(partialsRms([])).toBe(0);
	});
});

describe('softLimit', () => {
	const knee = dbToGain(-6);
	const ceiling = dbToGain(-1);

	it('is the identity up to the knee', () => {
		for (const sample of [0, 0.1, -0.3, knee, -knee]) {
			expect(softLimit(sample, knee, ceiling)).toBe(sample);
		}
	});

	it('bends continuously, keeps the sign and stays below the ceiling over full scale', () => {
		const justAbove = knee + 1e-6;
		expect(softLimit(justAbove, knee, ceiling)).toBeCloseTo(justAbove, 9);
		let previous = knee;
		for (let sample = knee + 0.01; sample <= 1; sample += 0.01) {
			const output = softLimit(sample, knee, ceiling);
			expect(output).toBeGreaterThan(previous);
			expect(output).toBeLessThan(ceiling);
			expect(softLimit(-sample, knee, ceiling)).toBe(-output);
			previous = output;
		}
	});

	it('never exceeds the ceiling, however loud the input', () => {
		for (const sample of [2, 10, 1e6, -1e6]) {
			expect(Math.abs(softLimit(sample, knee, ceiling))).toBeLessThanOrEqual(ceiling);
		}
	});
});

describe('softLimiterCurve', () => {
	it('maps [-1, 1] onto an odd-symmetric curve with a point at zero', () => {
		const curve = softLimiterCurve(-6, -1, 4097);
		expect(curve).toHaveLength(4097);
		expect(curve[2048]).toBe(0);
		expect(curve[0]).toBeCloseTo(-(curve[4096] ?? 0), 7);
		expect(curve[3072]).toBeCloseTo(0.5, 7);
		expect(Math.max(...curve)).toBeLessThan(dbToGain(-1));
		expect(Math.max(...curve)).toBeGreaterThan(dbToGain(-2));
	});

	it('rejects invalid parameters', () => {
		expect(() => softLimiterCurve(-6, -1, 4096)).toThrow(RangeError);
		expect(() => softLimiterCurve(-6, -1, 1)).toThrow(RangeError);
		expect(() => softLimiterCurve(-1, -6, 4097)).toThrow(RangeError);
	});
});
