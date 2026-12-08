import { describe, expect, it } from 'vitest';
import { areaGrid, areaMeans, pixelLuminance } from '../../harness/luminance.ts';
import { analyseCapture, luminanceTransitions, maxFlashesPerWindow } from './flash-analysis.ts';

const FRAME_MS = 1000 / 60;

function sampled(
	durationMs: number,
	value: (timeMs: number) => number,
): { times: number[]; values: number[] } {
	const times: number[] = [];
	const values: number[] = [];
	for (let frame = 0; frame * FRAME_MS <= durationMs; frame += 1) {
		times.push(frame * FRAME_MS);
		values.push(value(frame * FRAME_MS));
	}
	return { times, values };
}

function square(frequencyHz: number, low: number, high: number): (timeMs: number) => number {
	return (timeMs) => (Math.floor((timeMs / 1000) * frequencyHz * 2) % 2 === 0 ? low : high);
}

describe('flash counting', () => {
	it('counts a 5 Hz dark-bright alternation as 5 flashes a second', () => {
		const { times, values } = sampled(3000, square(5, 0, 0.5));
		const count = maxFlashesPerWindow(luminanceTransitions(times, values));
		expect(count.flashes).toBe(5);
	});

	it('counts a 1 Hz alternation as one flash a second', () => {
		const { times, values } = sampled(3000, square(1, 0.05, 0.4));
		expect(maxFlashesPerWindow(luminanceTransitions(times, values)).flashes).toBe(1);
	});

	it('ignores changes smaller than 10 % of the maximum luminance', () => {
		const { times, values } = sampled(3000, square(10, 0.2, 0.29));
		expect(luminanceTransitions(times, values)).toEqual([]);
	});

	it('ignores changes between two states that are both brighter than 0.8', () => {
		const { times, values } = sampled(3000, square(10, 0.82, 0.99));
		expect(luminanceTransitions(times, values)).toEqual([]);
	});

	it('counts a single smooth rise and fall as one flash at most', () => {
		const { times, values } = sampled(
			4000,
			(timeMs) => 0.6 * Math.sin((Math.PI * timeMs) / 4000) ** 2,
		);
		const transitions = luminanceTransitions(times, values);
		expect(transitions.map((transition) => Math.sign(transition.to - transition.from))).toEqual([
			1, -1,
		]);
		expect(maxFlashesPerWindow(transitions).flashes).toBeLessThanOrEqual(1);
	});

	it('reports every area of a capture', () => {
		const times = [0, FRAME_MS, 2 * FRAME_MS];
		const means = [0, 0.1, 0.5, 0.1, 0, 0.1];
		const reports = analyseCapture(times, means, 2);
		expect(reports).toHaveLength(2);
		expect(reports[0]?.largestFrameStep).toBeCloseTo(0.5);
		expect(reports[0]?.transitions).toBe(2);
		expect(reports[1]?.transitions).toBe(0);
	});
});

describe('area luminance', () => {
	it('places 341 × 256 areas every 64 px with the last ones flush with the edges', () => {
		const grid = areaGrid(1024, 768, 341, 256, 64);
		expect(grid.xs).toEqual([0, 64, 128, 192, 256, 320, 384, 448, 512, 576, 640, 683]);
		expect(grid.ys).toEqual([0, 64, 128, 192, 256, 320, 384, 448, 512]);
	});

	it('averages the relative luminance of each area', () => {
		const width = 4;
		const height = 2;
		const rgba = new Uint8ClampedArray(width * height * 4);
		for (let pixel = 0; pixel < width * height; pixel += 1) {
			const white = pixel % width < 2;
			rgba.fill(white ? 255 : 0, pixel * 4, pixel * 4 + 3);
			rgba[pixel * 4 + 3] = 255;
		}
		const luminance = pixelLuminance(rgba, 1, new Float64Array(width * height));
		const grid = areaGrid(width, height, 2, 2, 1);
		const means = areaMeans(
			luminance,
			grid,
			new Float64Array((width + 1) * (height + 1)),
			new Float64Array(3),
		);
		expect(Array.from(means)).toEqual([1, 0.5, 0]);
		const dimmed = pixelLuminance(rgba, 0.5, new Float64Array(width * height));
		expect(dimmed[0]).toBeCloseTo(0.2158, 3);
	});
});
