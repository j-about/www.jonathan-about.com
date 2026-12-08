import { describe, expect, it } from 'vitest';
import { createRandom, randomBetween, randomItem } from './random.ts';

function take(seed: number, count: number): number[] {
	const random = createRandom(seed);
	return Array.from({ length: count }, () => random());
}

describe('createRandom', () => {
	it('repeats the same sequence for the same seed', () => {
		expect(take(123, 20)).toEqual(take(123, 20));
		expect(take(123, 20)).not.toEqual(take(124, 20));
	});

	it('returns numbers in [0, 1) spread over the interval', () => {
		const values = take(9, 10_000);
		expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
		expect(Math.max(...values)).toBeLessThan(1);
		const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
		expect(mean).toBeGreaterThan(0.48);
		expect(mean).toBeLessThan(0.52);
	});
});

describe('helpers', () => {
	it('draws numbers within bounds and items from the list', () => {
		const random = createRandom(5);
		const items = ['a', 'b', 'c'] as const;
		const seen = new Set<string>();
		for (let index = 0; index < 200; index += 1) {
			const value = randomBetween(random, -2, 3);
			expect(value).toBeGreaterThanOrEqual(-2);
			expect(value).toBeLessThan(3);
			seen.add(randomItem(random, items));
		}
		expect([...seen].sort()).toEqual(['a', 'b', 'c']);
	});
});
