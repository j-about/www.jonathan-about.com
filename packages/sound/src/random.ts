/**
 * Seedable pseudo-random source (Mulberry32): a given seed always yields the
 * same sequence, which keeps generated noise and tick variations reproducible.
 */

/** Returns a number in [0, 1). */
export type RandomSource = () => number;

/** Creates a deterministic random source from a 32-bit seed. */
export function createRandom(seed: number): RandomSource {
	let state = Math.trunc(seed) >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** Uniform number in [min, max). */
export function randomBetween(random: RandomSource, min: number, max: number): number {
	return min + (max - min) * random();
}

/** Uniformly chosen element of a non-empty list. */
export function randomItem<T>(random: RandomSource, items: readonly [T, ...T[]]): T {
	const index = Math.min(items.length - 1, Math.floor(random() * items.length));
	return items[index] ?? items[0];
}
