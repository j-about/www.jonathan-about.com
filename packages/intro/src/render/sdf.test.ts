import { describe, expect, it } from 'vitest';
import { createRandom, type RandomSource } from '../random.ts';
import { computeSdf, SDF_EDGE } from './sdf.ts';

const INF = 1e20;

/**
 * Felzenszwalb–Huttenlocher transform of every column and every row of the
 * whole cell, the definition the windowed transform of `computeSdf` must
 * reproduce byte for byte.
 */
function wholeCellSdf(coverage: Uint8Array, width: number, height: number, radius: number) {
	const size = width * height;
	const outer = new Float64Array(size);
	const inner = new Float64Array(size);
	for (let index = 0; index < size; index += 1) {
		const alpha = (coverage[index] ?? 0) / 255;
		if (alpha >= 1) {
			outer[index] = 0;
			inner[index] = INF;
		} else if (alpha <= 0) {
			outer[index] = INF;
			inner[index] = 0;
		} else {
			const toEdge = 0.5 - alpha;
			outer[index] = toEdge > 0 ? toEdge * toEdge : 0;
			inner[index] = toEdge < 0 ? toEdge * toEdge : 0;
		}
	}
	const longest = Math.max(width, height);
	const f = new Float64Array(longest);
	const z = new Float64Array(longest + 1);
	const v = new Uint32Array(longest);
	const d = new Float64Array(longest);
	const line = (grid: Float64Array, offset: number, stride: number, length: number): void => {
		for (let q = 0; q < length; q += 1) {
			f[q] = grid[offset + q * stride] ?? INF;
		}
		v[0] = 0;
		z[0] = -INF;
		z[1] = INF;
		let k = 0;
		for (let q = 1; q < length; q += 1) {
			const fq = f[q] ?? INF;
			let s = 0;
			do {
				const r = v[k] ?? 0;
				s = (fq - (f[r] ?? INF) + q * q - r * r) / (2 * (q - r));
				if (s <= (z[k] ?? -INF)) {
					k -= 1;
					continue;
				}
				break;
			} while (k >= 0);
			k += 1;
			v[k] = q;
			z[k] = s;
			z[k + 1] = INF;
		}
		k = 0;
		for (let q = 0; q < length; q += 1) {
			while ((z[k + 1] ?? INF) < q) {
				k += 1;
			}
			const r = v[k] ?? 0;
			d[q] = (q - r) * (q - r) + (f[r] ?? INF);
		}
		for (let q = 0; q < length; q += 1) {
			grid[offset + q * stride] = d[q] ?? INF;
		}
	};
	for (const grid of [outer, inner]) {
		for (let x = 0; x < width; x += 1) {
			line(grid, x, width, height);
		}
		for (let y = 0; y < height; y += 1) {
			line(grid, y * width, 1, width);
		}
	}
	const output = new Uint8Array(size);
	for (let index = 0; index < size; index += 1) {
		const distance = Math.sqrt(outer[index] ?? INF) - Math.sqrt(inner[index] ?? INF);
		const value = 1 - (distance / radius + (1 - SDF_EDGE));
		output[index] = Math.round(255 * Math.min(1, Math.max(0, value)));
	}
	return output;
}

/** Anti-aliased ellipses, some of them hollow, at random places (possibly past the edges). */
function blobs(random: RandomSource, width: number, height: number, count: number): Uint8Array {
	const coverage = new Uint8Array(width * height);
	for (let blob = 0; blob < count; blob += 1) {
		const cx = (random() * 1.2 - 0.1) * width;
		const cy = (random() * 1.2 - 0.1) * height;
		const rx = 1 + random() * width * 0.3;
		const ry = 1 + random() * height * 0.3;
		const hole = random() < 0.4 ? 0.3 + random() * 0.4 : 0;
		for (let y = 0; y < height; y += 1) {
			for (let x = 0; x < width; x += 1) {
				const distance = Math.hypot((x + 0.5 - cx) / rx, (y + 0.5 - cy) / ry);
				const outside = (distance - 1) * Math.min(rx, ry);
				const inside = hole > 0 ? (hole - distance) * Math.min(rx, ry) : Number.NEGATIVE_INFINITY;
				const alpha = Math.min(1, Math.max(0, 0.5 - Math.max(outside, inside)));
				const index = y * width + x;
				coverage[index] = Math.max(coverage[index] ?? 0, Math.round(alpha * 255));
			}
		}
	}
	return coverage;
}

/** Sparse pixels of random coverage, including full and nearly empty ones. */
function speckles(random: RandomSource, width: number, height: number): Uint8Array {
	const coverage = new Uint8Array(width * height);
	for (let index = 0; index < coverage.length; index += 1) {
		if (random() < 0.02) {
			const pick = random();
			coverage[index] = pick < 0.3 ? 255 : pick < 0.4 ? 1 : Math.floor(random() * 256);
		}
	}
	return coverage;
}

function rectangle(
	width: number,
	height: number,
	x0: number,
	y0: number,
	x1: number,
	y1: number,
	value: number,
): Uint8Array {
	const coverage = new Uint8Array(width * height);
	for (let y = y0; y < y1; y += 1) {
		coverage.fill(value, y * width + x0, y * width + x1);
	}
	return coverage;
}

describe('computeSdf', () => {
	const cells = [
		{ width: 64, height: 64, radius: 16 },
		{ width: 192, height: 192, radius: 40 },
		{ width: 41, height: 23, radius: 7 },
	];

	for (const { width, height, radius } of cells) {
		it(`matches the whole-cell transform byte for byte (${width} × ${height}, radius ${radius})`, () => {
			const random = createRandom(width * 7919 + height);
			const masks: Uint8Array[] = [
				new Uint8Array(width * height),
				new Uint8Array(width * height).fill(255),
				new Uint8Array(width * height).fill(128),
				rectangle(width, height, 0, 0, 1, 1, 255),
				rectangle(width, height, width - 1, height - 1, width, height, 3),
				rectangle(width, height, 2, 3, width - 2, height - 3, 255),
				rectangle(width, height, Math.floor(width / 2), 0, Math.floor(width / 2) + 1, height, 200),
				rectangle(width, height, 0, Math.floor(height / 3), width, Math.floor(height / 3) + 2, 90),
			];
			for (let sample = 0; sample < 24; sample += 1) {
				masks.push(blobs(random, width, height, 1 + Math.floor(random() * 3)));
			}
			for (let sample = 0; sample < 6; sample += 1) {
				masks.push(speckles(random, width, height));
			}
			for (const [index, mask] of masks.entries()) {
				const expected = wholeCellSdf(mask, width, height, radius);
				const actual = computeSdf(mask, width, height, radius);
				expect(actual.length).toBe(expected.length);
				const firstDifference = actual.findIndex((value, at) => value !== expected[at]);
				expect(firstDifference, `mask ${index}`).toBe(-1);
			}
		});
	}

	it('places the glyph edge at SDF_EDGE and saturates beyond the radius', () => {
		const width = 64;
		const coverage = rectangle(width, width, 16, 16, 48, 48, 255);
		const field = computeSdf(coverage, width, width, 16);
		const at = (x: number, y: number): number => field[y * width + x] ?? -1;
		expect(at(32, 32)).toBe(255);
		expect(at(16, 32)).toBeGreaterThan(Math.round(255 * SDF_EDGE));
		expect(at(15, 32)).toBeLessThan(Math.round(255 * SDF_EDGE));
		expect(at(0, 0)).toBe(0);
		expect(at(2, 32)).toBe(0);
	});

	it('returns an empty field for an empty mask', () => {
		expect(computeSdf(new Uint8Array(16), 4, 4, 2).every((value) => value === 0)).toBe(true);
	});

	it('rejects a short coverage array and a radius that is not positive', () => {
		expect(() => computeSdf(new Uint8Array(15), 4, 4, 2)).toThrow(RangeError);
		expect(() => computeSdf(new Uint8Array(16), 4, 4, 0)).toThrow(RangeError);
		expect(() => computeSdf(new Uint8Array(16), 4, 4, Number.NaN)).toThrow(RangeError);
	});
});
