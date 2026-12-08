/**
 * Digital rain of phases 1 to 3.
 *
 * Each column has a fixed fall rate (about 24 cells per second, varying
 * slightly between columns) and a list of drops, each with a start time, a
 * trail length and a gain. A drop's head advances one whole cell at a time:
 * its row at time t is floor((t - start) × rate). Every column's first drop
 * starts at a random moment of phase 1, so the rain reaches full density at
 * the end of phase 1; no drop starts from phase 3 on, and the trails fade
 * out between the start of phase 3 and the trail-fade cue.
 *
 * The glyph of a cell is a pure function of (seed, column, row, epoch): each
 * cell changes glyph with its own period, most of them slowly, a few fast,
 * and a head draws another glyph at every step.
 */
import type { IntroTimeline } from '@jonathan-about/shared/intro';
import type { RainLayout } from '../layout.ts';
import { createRandom, hash32, hashUnit } from '../random.ts';
import { rainGlyphFromHash } from './glyphs.ts';
import { smoothstep } from './math.ts';

/** Mean fall rate of the heads, in cells per second (one cell per frame at 24 fps). */
export const RAIN_RATE_CELLS_PER_S = 24;
/** Relative variation of the fall rate between columns (±). */
export const RAIN_RATE_VARIATION = 0.1;
/** Trail length range, as a fraction of the number of rows. */
const TRAIL_MIN = 0.3;
const TRAIL_MAX = 0.95;
/** Gap between two drops of a column, as a multiple of the time a head takes to cross the screen. */
const GAP_MIN = 0.3;
const GAP_MAX = 1.4;
/** Probability and length range of an idle pause added to a gap, which leaves the column empty. */
const IDLE_PROBABILITY = 0.3;
const IDLE_MIN_MS = 400;
const IDLE_MAX_MS = 2000;
const MIN_GAP_MS = 150;
/** Fraction of phase 1 within which every first drop starts. */
const ONSET_SPAN = 0.97;
/** Glyph change period range of a trail cell: most cells change slowly, a few quickly. */
const GLYPH_PERIOD_MIN_MS = 90;
const GLYPH_PERIOD_MAX_MS = 2300;
/** Most drops visible in one column at a time that the frame state keeps. */
export const MAX_VISIBLE_DROPS = 8;

/** Salts that keep the hash streams of different properties independent. */
const SALT_COLUMN = 0x7261696e;
const SALT_PERIOD = 2;
const SALT_PHASE = 3;
const SALT_GLYPH = 4;
const SALT_HEAD = 5;

export interface RainPlan {
	readonly seed: number;
	readonly columns: number;
	readonly rows: number;
	/** Fall rate of each column, in cells per second. */
	readonly rates: Float32Array;
	/** Drops of column c are `dropOffsets[c]` to `dropOffsets[c + 1] - 1`, in start order. */
	readonly dropOffsets: Uint32Array;
	readonly dropStart: Float64Array;
	/** Trail length in cells, head excluded. */
	readonly dropLength: Float32Array;
	/** Brightness multiplier of the drop, in (0, 1]. */
	readonly dropGain: Float32Array;
	/** No drop starts at or after this time (start of phase 3). */
	readonly lastStartMs: number;
	readonly fadeStartMs: number;
	readonly fadeEndMs: number;
	/** The rain is not drawn from this time on (end of phase 3). */
	readonly endMs: number;
}

export function createRainPlan(
	layout: RainLayout,
	timeline: IntroTimeline,
	seed: number,
): RainPlan {
	const [phase1, , phase3] = timeline.phases;
	if (phase1 === undefined || phase3 === undefined) {
		throw new RangeError('The timeline has no phase 1 or phase 3.');
	}
	const rates = new Float32Array(layout.columns);
	const offsets = new Uint32Array(layout.columns + 1);
	const starts: number[] = [];
	const lengths: number[] = [];
	const gains: number[] = [];
	const onsetSpan = (phase1.endMs - phase1.startMs) * ONSET_SPAN;

	for (let column = 0; column < layout.columns; column += 1) {
		const random = createRandom(hash32(seed, column, SALT_COLUMN));
		const rate = RAIN_RATE_CELLS_PER_S * (1 + RAIN_RATE_VARIATION * (2 * random() - 1));
		rates[column] = rate;
		offsets[column] = starts.length;
		const crossMs = (layout.rows / rate) * 1000;
		let start = phase1.startMs + random() * onsetSpan;
		while (start < phase3.startMs) {
			starts.push(start);
			lengths.push(layout.rows * (TRAIL_MIN + (TRAIL_MAX - TRAIL_MIN) * random()));
			gains.push(0.75 + 0.25 * random());
			let gap = crossMs * (GAP_MIN + (GAP_MAX - GAP_MIN) * random());
			if (random() < IDLE_PROBABILITY) {
				gap += IDLE_MIN_MS + (IDLE_MAX_MS - IDLE_MIN_MS) * random();
			}
			start += Math.max(gap, MIN_GAP_MS);
		}
	}
	offsets[layout.columns] = starts.length;

	return {
		seed,
		columns: layout.columns,
		rows: layout.rows,
		rates,
		dropOffsets: offsets,
		dropStart: Float64Array.from(starts),
		dropLength: Float32Array.from(lengths),
		dropGain: Float32Array.from(gains),
		lastStartMs: phase3.startMs,
		fadeStartMs: phase3.startMs,
		fadeEndMs: timeline.cues.trailFadeEndMs,
		endMs: phase3.endMs,
	};
}

/** Row of a drop's head at `timeMs` (negative before its start). */
export function headRow(plan: RainPlan, column: number, drop: number, timeMs: number): number {
	const start = plan.dropStart[drop] ?? 0;
	const rate = plan.rates[column] ?? RAIN_RATE_CELLS_PER_S;
	if (timeMs < start) {
		return -1;
	}
	return Math.floor(((timeMs - start) * rate) / 1000);
}

/** Global intensity of the rain: 1, then fading out over the trail-fade span of phase 3. */
export function rainFade(plan: RainPlan, timeMs: number): number {
	if (timeMs >= plan.endMs) {
		return 0;
	}
	return 1 - smoothstep(plan.fadeStartMs, plan.fadeEndMs, timeMs);
}

/** Drops of one column visible in one frame; preallocated and reused. */
export interface RainColumnState {
	count: number;
	readonly heads: Int32Array;
	readonly lengths: Float32Array;
	readonly gains: Float32Array;
}

export function createRainColumnState(): RainColumnState {
	return {
		count: 0,
		heads: new Int32Array(MAX_VISIBLE_DROPS),
		lengths: new Float32Array(MAX_VISIBLE_DROPS),
		gains: new Float32Array(MAX_VISIBLE_DROPS),
	};
}

/** Collects the drops of `column` that are on screen at `timeMs`. */
export function writeRainColumn(
	plan: RainPlan,
	column: number,
	timeMs: number,
	state: RainColumnState,
): void {
	state.count = 0;
	const first = plan.dropOffsets[column] ?? 0;
	const end = plan.dropOffsets[column + 1] ?? first;
	for (let drop = end - 1; drop >= first; drop -= 1) {
		const head = headRow(plan, column, drop, timeMs);
		if (head < 0) {
			continue;
		}
		const length = plan.dropLength[drop] ?? 0;
		if (head - length > plan.rows) {
			break;
		}
		if (state.count < MAX_VISIBLE_DROPS) {
			state.heads[state.count] = head;
			state.lengths[state.count] = length;
			state.gains[state.count] = plan.dropGain[drop] ?? 1;
			state.count += 1;
		}
	}
}

export const RAIN_NONE = 0;
export const RAIN_TRAIL = 1;
export const RAIN_HEAD = 2;
export type RainCellKind = typeof RAIN_NONE | typeof RAIN_TRAIL | typeof RAIN_HEAD;

/** State of one rain cell; preallocated and reused. */
export interface RainCell {
	kind: RainCellKind;
	/** Position along the trail: 1 just behind the head, towards 0 at the tail end. */
	level: number;
	/** Brightness multiplier: drop gain times the global fade. */
	intensity: number;
	glyph: number;
}

export function createRainCell(): RainCell {
	return { kind: RAIN_NONE, level: 0, intensity: 0, glyph: 0 };
}

/** Glyph of a trail cell: changes with the cell's own period. */
export function trailGlyph(seed: number, column: number, row: number, timeMs: number): number {
	const period =
		GLYPH_PERIOD_MIN_MS +
		(GLYPH_PERIOD_MAX_MS - GLYPH_PERIOD_MIN_MS) * hashUnit(seed, column, row, SALT_PERIOD) ** 2;
	const phase = hashUnit(seed, column, row, SALT_PHASE) * period;
	const epoch = Math.floor((timeMs + phase) / period);
	return rainGlyphFromHash(hash32(seed, column, row, epoch, SALT_GLYPH));
}

/** Glyph of a head: a different one at every step. */
export function headGlyph(seed: number, column: number, row: number): number {
	return rainGlyphFromHash(hash32(seed, column, row, SALT_HEAD));
}

/**
 * State of the cell at (`column`, `row`) from the column's frame state,
 * written into `out`. The nearest head above the cell wins.
 */
export function rainCellAt(
	plan: RainPlan,
	state: RainColumnState,
	column: number,
	row: number,
	timeMs: number,
	fade: number,
	out: RainCell,
): void {
	let bestLevel = -1;
	let bestGain = 0;
	let head = false;
	for (let index = 0; index < state.count; index += 1) {
		const distance = (state.heads[index] ?? 0) - row;
		const length = state.lengths[index] ?? 0;
		if (distance < 0 || distance > length) {
			continue;
		}
		const level = distance === 0 ? 1 : 1 - distance / (length + 1);
		if (level > bestLevel) {
			bestLevel = level;
			bestGain = state.gains[index] ?? 1;
			head = distance === 0;
		}
	}
	if (bestLevel < 0 || fade <= 0) {
		out.kind = RAIN_NONE;
		out.level = 0;
		out.intensity = 0;
		return;
	}
	out.kind = head ? RAIN_HEAD : RAIN_TRAIL;
	out.level = bestLevel;
	out.intensity = bestGain * fade;
	out.glyph = head ? headGlyph(plan.seed, column, row) : trailGlyph(plan.seed, column, row, timeMs);
}

/** Number of columns with at least one drop on screen at `timeMs`. */
export function activeColumnCount(plan: RainPlan, timeMs: number): number {
	const state = createRainColumnState();
	let active = 0;
	for (let column = 0; column < plan.columns; column += 1) {
		writeRainColumn(plan, column, timeMs, state);
		if (state.count > 0) {
			active += 1;
		}
	}
	return active;
}

/** Start time of the first drop of `column`. */
export function firstDropStart(plan: RainPlan, column: number): number {
	const first = plan.dropOffsets[column] ?? 0;
	return plan.dropStart[first] ?? Number.POSITIVE_INFINITY;
}
