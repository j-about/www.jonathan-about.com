import { describe, expect, it } from 'vitest';
import { paletteRgb, relativeLuminance } from '../colors.ts';
import { createBloomState, writeBloom } from './bloom.ts';
import {
	brightestCyclingLuminance,
	cyclingDigitWorstStep,
	FLASH_AREA_HEIGHT,
	FLASH_AREA_WIDTH,
	FLASH_LUMINANCE_STEP,
	flashAreaFor,
	MAX_FLASHES_PER_SECOND,
} from './flash.ts';
import { phaseSpan, seedPlan } from './test-support.ts';
import { letterToggleTimes } from './title.ts';
import { cyclingGain, tunnelBrightness } from './trace.ts';

/** Number of local maxima of a sampled curve, plateaus counted once. */
function peaks(values: readonly number[]): number {
	let count = 0;
	let rising = false;
	for (let index = 1; index < values.length; index += 1) {
		const delta = (values[index] ?? 0) - (values[index - 1] ?? 0);
		if (delta > 1e-9) {
			rising = true;
		} else if (delta < -1e-9 && rising) {
			count += 1;
			rising = false;
		}
	}
	return count + (rising ? 1 : 0);
}

describe('flash limiter', () => {
	const plan = seedPlan();

	it('uses the WCAG area of 341 × 256 at 1024 × 768 and scales it with the screen', () => {
		expect(flashAreaFor(1024, 768)).toEqual({ width: FLASH_AREA_WIDTH, height: FLASH_AREA_HEIGHT });
		expect(flashAreaFor(2048, 1536)).toEqual({ width: 682, height: 512 });
	});

	it('keeps the cycling digits too dark to flash, whatever their shape', () => {
		expect(brightestCyclingLuminance()).toBeLessThan(0.14);
		expect(cyclingDigitWorstStep()).toBeLessThan(FLASH_LUMINANCE_STEP);
		for (let column = -20; column < 20; column += 1) {
			for (let row = 0; row < 20; row += 1) {
				const gain = cyclingGain(plan.trace, column, row);
				expect(gain).toBeGreaterThan(0);
				expect(gain).toBeLessThanOrEqual(1.1);
			}
		}
		expect(relativeLuminance(paletteRgb.traceTypical)).toBeLessThan(FLASH_LUMINANCE_STEP * 1.2);
	});

	it('toggles each title letter at most three times in any second', () => {
		for (let letter = 0; letter < plan.title.count; letter += 1) {
			const flicker = letterToggleTimes(plan.title, letter).slice(1, 4);
			for (const start of flicker) {
				const inWindow = flicker.filter((time) => time >= start && time < start + 1000);
				expect(inWindow.length / 2).toBeLessThanOrEqual(MAX_FLASHES_PER_SECOND);
			}
		}
	});

	it('makes the tunnel peak and the final bloom single, smooth luminance changes', () => {
		const phase8 = phaseSpan(plan, 8);
		const tunnel: number[] = [];
		for (let time = phase8.startMs; time < phase8.endMs; time += 1000 / 60) {
			tunnel.push(tunnelBrightness(plan.trace, time));
		}
		expect(peaks(tunnel)).toBe(1);
		for (let index = 1; index < tunnel.length; index += 1) {
			expect(Math.abs((tunnel[index] ?? 0) - (tunnel[index - 1] ?? 0))).toBeLessThan(0.05);
		}

		const phase10 = phaseSpan(plan, 10);
		const bloom = createBloomState();
		const intensities: number[] = [];
		for (let time = phase10.startMs; time < phase10.endMs; time += 1000 / 60) {
			writeBloom(plan.bloom, 1280, 720, time, bloom);
			intensities.push(bloom.intensity);
		}
		expect(peaks(intensities)).toBe(1);
		for (let index = 1; index < intensities.length; index += 1) {
			expect(Math.abs((intensities[index] ?? 0) - (intensities[index - 1] ?? 0))).toBeLessThan(0.2);
		}
	});
});
