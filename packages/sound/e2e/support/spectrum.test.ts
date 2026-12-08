import { describe, expect, it } from 'vitest';
import {
	bandPower,
	peakDbfs,
	peakFrequency,
	powerSpectrum,
	rmsDbfs,
	totalPower,
} from './spectrum.ts';

const SAMPLE_RATE = 48000;
const SIZE = 65536;

function tone(
	partials: readonly (readonly [frequency: number, amplitude: number])[],
): Float64Array {
	const samples = new Float64Array(SIZE);
	for (let index = 0; index < SIZE; index += 1) {
		const time = index / SAMPLE_RATE;
		samples[index] = partials.reduce(
			(sum, [frequency, amplitude]) => sum + amplitude * Math.sin(2 * Math.PI * frequency * time),
			0,
		);
	}
	return samples;
}

describe('powerSpectrum', () => {
	it('locates partials and their relative power', () => {
		const spectrum = powerSpectrum(
			tone([
				[50, 1],
				[100, 0.5],
			]),
			SAMPLE_RATE,
		);
		expect(peakFrequency(spectrum)).toBeCloseTo(50, 0);
		const fundamental = bandPower(spectrum, 48, 52);
		const second = bandPower(spectrum, 98, 102);
		expect(second / fundamental).toBeCloseTo(0.25, 2);
		expect((fundamental + second) / totalPower(spectrum)).toBeGreaterThan(0.999);
		expect(bandPower(spectrum, 8000, 24000) / totalPower(spectrum)).toBeLessThan(1e-9);
	});

	it('sees energy above 8 kHz when it is there', () => {
		const spectrum = powerSpectrum(
			tone([
				[50, 1],
				[15734, 0.1],
			]),
			SAMPLE_RATE,
		);
		const ratio = bandPower(spectrum, 8000, 24000) / totalPower(spectrum);
		expect(ratio).toBeCloseTo(0.01 / 1.01, 3);
	});

	it('rejects sizes that are not powers of two', () => {
		expect(() => powerSpectrum(new Float64Array(1000), SAMPLE_RATE)).toThrow(RangeError);
	});
});

describe('levels', () => {
	it('measures the RMS and peak of a full-scale sine', () => {
		const samples = tone([[1000, 1]]);
		expect(rmsDbfs(samples)).toBeCloseTo(-3.01, 2);
		expect(peakDbfs(samples)).toBeCloseTo(0, 2);
	});
});
