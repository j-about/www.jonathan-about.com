/** Small numeric helpers shared by the plans. */

export function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

export function clamp01(value: number): number {
	return clamp(value, 0, 1);
}

export function lerp(from: number, to: number, amount: number): number {
	return from + (to - from) * amount;
}

/** Hermite step between two edges; 0 below `edge0`, 1 above `edge1`. */
export function smoothstep(edge0: number, edge1: number, value: number): number {
	if (edge1 === edge0) {
		return value < edge0 ? 0 : 1;
	}
	const t = clamp01((value - edge0) / (edge1 - edge0));
	return t * t * (3 - 2 * t);
}

/** Position of `value` between `from` and `to`, clamped to [0, 1]. */
export function progress(from: number, to: number, value: number): number {
	if (to <= from) {
		return value < from ? 0 : 1;
	}
	return clamp01((value - from) / (to - from));
}

export function easeInQuad(t: number): number {
	return t * t;
}

export function easeInOutCubic(t: number): number {
	return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

/**
 * Spreads `count` cue times from `start` to `end`, the first at `start` and
 * the last at `end`, each inner time moved by up to `jitter` of the spacing.
 * Inner times stay in increasing order because the jitter is below half the
 * spacing.
 */
export function spreadTimes(
	count: number,
	start: number,
	end: number,
	jitter: number,
	random: () => number,
): number[] {
	if (count <= 0) {
		return [];
	}
	if (count === 1) {
		return [start];
	}
	const step = (end - start) / (count - 1);
	const bounded = Math.min(Math.max(jitter, 0), 0.45);
	const times: number[] = [];
	for (let index = 0; index < count; index += 1) {
		const offset = index === 0 || index === count - 1 ? 0 : (random() * 2 - 1) * bounded * step;
		times.push(start + index * step + offset);
	}
	return times;
}
