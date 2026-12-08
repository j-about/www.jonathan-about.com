/**
 * Flash counting of WCAG 2.3.1 (general flash threshold) on the mean
 * relative luminance of one screen area over time.
 *
 * A transition is a change of at least `FLASH_LUMINANCE_STEP` (10 % of the
 * maximum relative luminance) between a local extreme and the opposite
 * extreme that follows it, where the darker of the two is below
 * `FLASH_DARK_LIMIT`. A flash is a pair of opposing transitions, so the
 * number of flashes in a window is half the number of transitions in it,
 * rounded down. Slow ramps count as one transition however long they last,
 * and a change smaller than the step never counts, whatever its speed.
 */
import { FLASH_DARK_LIMIT, FLASH_LUMINANCE_STEP } from '../../src/sequencer/flash.ts';

export interface Transition {
	/** Time of the sample at which the change reached the step. */
	readonly timeMs: number;
	readonly from: number;
	readonly to: number;
}

/** Transitions of a luminance series sampled at `times`. */
export function luminanceTransitions(
	times: readonly number[],
	values: readonly number[],
	step: number = FLASH_LUMINANCE_STEP,
	darkLimit: number = FLASH_DARK_LIMIT,
): Transition[] {
	const transitions: Transition[] = [];
	const first = values[0];
	if (first === undefined) {
		return transitions;
	}
	let low = first;
	let high = first;
	let lowIndex = 0;
	let highIndex = 0;
	/** 0 until the first change of a full step, then +1 while rising and -1 while falling. */
	let direction = 0;
	let extreme = first;
	const record = (from: number, to: number, index: number): void => {
		if (Math.min(from, to) < darkLimit) {
			transitions.push({ timeMs: times[index] ?? 0, from, to });
		}
	};
	for (let index = 1; index < values.length; index += 1) {
		const value = values[index] ?? 0;
		if (direction === 0) {
			if (value > high) {
				high = value;
				highIndex = index;
			}
			if (value < low) {
				low = value;
				lowIndex = index;
			}
			if (high - low >= step) {
				if (highIndex > lowIndex) {
					record(low, high, index);
					direction = 1;
					extreme = high;
				} else {
					record(high, low, index);
					direction = -1;
					extreme = low;
				}
			}
		} else if (direction > 0) {
			if (value >= extreme) {
				extreme = value;
			} else if (extreme - value >= step) {
				record(extreme, value, index);
				direction = -1;
				extreme = value;
			}
		} else if (value <= extreme) {
			extreme = value;
		} else if (value - extreme >= step) {
			record(extreme, value, index);
			direction = 1;
			extreme = value;
		}
	}
	return transitions;
}

export interface FlashCount {
	/** Most flashes in any window of `windowMs`. */
	readonly flashes: number;
	/** Most transitions in any window of `windowMs`. */
	readonly transitions: number;
	/** Start of the window with the most transitions, or NaN without transition. */
	readonly atMs: number;
}

/** Most flashes in any sliding window of `windowMs` (one second by default). */
export function maxFlashesPerWindow(
	transitions: readonly Transition[],
	windowMs = 1000,
): FlashCount {
	let most = 0;
	let atMs = Number.NaN;
	let end = 0;
	for (let start = 0; start < transitions.length; start += 1) {
		const from = transitions[start]?.timeMs ?? 0;
		end = Math.max(end, start);
		while (end < transitions.length && (transitions[end]?.timeMs ?? 0) < from + windowMs) {
			end += 1;
		}
		if (end - start > most) {
			most = end - start;
			atMs = from;
		}
	}
	return { flashes: Math.floor(most / 2), transitions: most, atMs };
}

export interface AreaReport extends FlashCount {
	/** Index of the area in the capture, row by row. */
	readonly area: number;
	/** Largest change between two consecutive frames. */
	readonly largestFrameStep: number;
}

/** Flash count of every area of a capture whose means are stored frame after frame. */
export function analyseCapture(
	times: readonly number[],
	means: readonly number[],
	areaCount: number,
): AreaReport[] {
	const reports: AreaReport[] = [];
	for (let area = 0; area < areaCount; area += 1) {
		const values = times.map((_, frame) => means[frame * areaCount + area] ?? 0);
		let largestFrameStep = 0;
		for (let frame = 1; frame < values.length; frame += 1) {
			largestFrameStep = Math.max(
				largestFrameStep,
				Math.abs((values[frame] ?? 0) - (values[frame - 1] ?? 0)),
			);
		}
		reports.push({
			area,
			largestFrameStep,
			...maxFlashesPerWindow(luminanceTransitions(times, values)),
		});
	}
	return reports;
}
