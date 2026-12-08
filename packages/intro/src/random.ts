/**
 * Deterministic randomness of the intro.
 *
 * Two kinds of source are used. `createRandom` is a sequential generator
 * (Mulberry32) for the plans built once at start. `hashUnit` is a stateless
 * hash of integer coordinates (seed, column, row, epoch...), so that the
 * state of any cell at any time is a pure function of its coordinates and
 * can be evaluated in any order without replaying a sequence.
 */

/** Returns a number in [0, 1). */
export type RandomSource = () => number;

/** Creates a deterministic sequential source from a 32-bit seed (Mulberry32). */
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

/** Integer finaliser with good avalanche (lowbias32 by C. Wellons). */
function mix32(value: number): number {
	let h = value >>> 0;
	h ^= h >>> 16;
	h = Math.imul(h, 0x7feb352d);
	h ^= h >>> 15;
	h = Math.imul(h, 0x846ca68b);
	h ^= h >>> 16;
	return h >>> 0;
}

/** Unsigned 32-bit hash of a seed and up to four integer coordinates. */
export function hash32(seed: number, a: number, b = 0, c = 0, d = 0): number {
	let h = mix32(seed ^ 0x9e3779b9);
	h = mix32((h + (a | 0)) >>> 0);
	h = mix32((h ^ (b | 0)) >>> 0);
	h = mix32((h + (c | 0)) >>> 0);
	h = mix32((h ^ (d | 0)) >>> 0);
	return h;
}

/** Uniform number in [0, 1) derived from a seed and integer coordinates. */
export function hashUnit(seed: number, a: number, b = 0, c = 0, d = 0): number {
	return hash32(seed, a, b, c, d) / 4294967296;
}

/** Uniform number in [min, max). */
export function randomBetween(random: RandomSource, min: number, max: number): number {
	return min + (max - min) * random();
}

/** Copy of `items` in a uniformly random order (Fisher-Yates). */
export function shuffled<T>(items: readonly T[], random: RandomSource): T[] {
	const result = items.slice();
	for (let index = result.length - 1; index > 0; index -= 1) {
		const other = Math.floor(random() * (index + 1));
		const current = result[index];
		const swapped = result[other];
		if (current !== undefined && swapped !== undefined) {
			result[index] = swapped;
			result[other] = current;
		}
	}
	return result;
}

/** Seed used when the caller gives none: different on every start. */
export function freshSeed(): number {
	const buffer = new Uint32Array(1);
	globalThis.crypto.getRandomValues(buffer);
	return buffer[0] ?? 1;
}
