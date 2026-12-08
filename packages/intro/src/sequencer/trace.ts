/**
 * Traced number: digit grid of phase 6, close-up of phase 7, dive of
 * phase 8.
 *
 * The world is measured in digit heights. The traced number sits along the
 * top edge (centred on x = 0, y = 0) and the grid of cycling digits lies
 * below it, its columns grouped in blocks of four whose gaps widen as the
 * framing tightens. A framing (camera) maps the dive digit to a screen
 * position at a scale in pixels per digit height.
 *
 * Phase 6 is a sequence of shots separated by the hard cuts. The digit
 * height, as a fraction of the screen height, grows exponentially from the
 * first framing to `TRACE_END_DIGIT_HEIGHT` at the end of the phase: a share
 * of the growth is a continuous push-in within each shot, the rest jumps at
 * each cut. The digits of the number lock one by one in random order between
 * the first and last lock cues; positions not found yet stay blank.
 */
import type { IntroTimeline } from '@jonathan-about/shared/intro';
import type { ResolvedContent } from '../content.ts';
import {
	TRACE_BLOCK_COLUMNS,
	TRACE_COLUMN_PITCH,
	TRACE_ROW_PITCH,
	type TraceLayout,
} from '../layout.ts';
import { createRandom, hash32, hashUnit, shuffled } from '../random.ts';
import { easeInOutCubic, easeInQuad, lerp, progress, smoothstep, spreadTimes } from './math.ts';

/** Digit height at the end of phase 6, as a fraction of the screen height. */
export const TRACE_END_DIGIT_HEIGHT = 0.4;
/**
 * Narrowest width-to-height ratio of the frame the end digit height refers
 * to: on taller screens (phones in portrait) it is measured against
 * `width / FRAME_MIN_ASPECT`, which is smaller than the height, so that the
 * last shots still show several digits side by side.
 */
const FRAME_MIN_ASPECT = 4 / 3;
/** Share of the phase 6 zoom spent as a continuous push-in; the rest jumps at the cuts. */
const PUSH_IN_SHARE = 0.35;
/** Screen position of the dive digit at the end of phase 6, as fractions of the screen. */
const END_TARGET_X = 0.64;
const END_TARGET_Y = 0.3;
/** Gap between blocks of four columns, in digit heights, at the first and last framing. */
const BLOCK_GAP_START = 0.25;
const BLOCK_GAP_END = 0.9;
/** Glyph change period of the cycling digits: short while they are small, longer when large. */
const CYCLE_PERIOD_SMALL_MS = 60;
const CYCLE_PERIOD_LARGE_MS = 150;
/** Digit heights (fraction of the screen) between which the cycling period lengthens. */
const CYCLE_SLOW_FROM = 0.06;
const CYCLE_SLOW_TO = 0.3;
/** Brightness range of the cycling digits relative to the typical trace colour. */
export const CYCLING_GAIN_MIN = 0.65;
export const CYCLING_GAIN_MAX = 1.1;
/** Duration of the highlight of a digit that has just locked. */
export const LOCK_HIGHLIGHT_MS = 450;
/** Phase 7: digit height of the close-up and slow push-in over the phase. */
const CLOSE_UP_DIGIT_HEIGHT = 0.62;
const CLOSE_UP_MAX_WIDTH = 0.88;
const CLOSE_UP_PUSH_IN = 0.06;
/** Phase 8: fraction of the time to the peak at which the camera passes through the ring. */
const DIVE_ENTRY_SHARE = 0.75;
/** Tunnel brightness at the start of phase 8, relative to the peak. */
const TUNNEL_START_BRIGHTNESS = 0.2;
/** Fraction of the post-peak span after which the far end has opened past the screen corners. */
const TUNNEL_OPEN_END_SHARE = 0.96;
const SALT_LOCK = 0x6c6f636b;
const SALT_CELL_GAIN = 11;
const SALT_CELL_PHASE = 12;
const SALT_CELL_DIGIT = 13;

/**
 * Geometry of the dive digit's glyph (a zero: an elliptic ring), relative to
 * the centre of its character cell, in digit heights. Measured from the
 * rendered glyph; the defaults describe Kosugi Maru's zero.
 */
export interface RingGeometry {
	readonly centerX: number;
	readonly centerY: number;
	readonly holeHalfWidth: number;
	readonly holeHalfHeight: number;
	readonly outerHalfWidth: number;
	readonly outerHalfHeight: number;
}

export const DEFAULT_RING: RingGeometry = {
	centerX: 0,
	centerY: 0,
	holeHalfWidth: 0.17,
	holeHalfHeight: 0.36,
	outerHalfWidth: 0.31,
	outerHalfHeight: 0.5,
};

export interface TracePlan {
	readonly seed: number;
	readonly layout: TraceLayout;
	readonly ring: RingGeometry;
	readonly width: number;
	readonly height: number;
	readonly phase6StartMs: number;
	readonly phase7StartMs: number;
	readonly phase8StartMs: number;
	readonly phase8EndMs: number;
	readonly peakMs: number;
	/** Shot boundaries of phase 6: shot k spans `shotStart[k]` to `shotStart[k + 1]`. */
	readonly shotStart: Float64Array;
	/** Natural logarithm of the digit height fraction at the start and end of each shot. */
	readonly shotLogStart: Float64Array;
	readonly shotLogEnd: Float64Array;
	readonly logStart: number;
	readonly logEnd: number;
	/** Glyph change period of the cycling digits in each shot. */
	readonly shotCyclePeriod: Float64Array;
	/** Lock time of each digit of the number (indexed like `digitCharIndexes`). */
	readonly lockTimes: Float64Array;
	readonly firstLockMs: number;
	readonly numberChars: readonly string[];
	/** For each character of the number: its digit index, or -1 for other characters. */
	readonly charDigit: Int32Array;
	readonly diveCharIndex: number;
	/** First character of the close-up (the second digit before the dive digit, when it exists). */
	readonly closeUpFirstChar: number;
}

export function createTracePlan(
	resolved: ResolvedContent,
	layout: TraceLayout,
	timeline: IntroTimeline,
	screen: { readonly width: number; readonly height: number },
	seed: number,
	ring: RingGeometry = DEFAULT_RING,
): TracePlan {
	const [, , , , , phase6, phase7, phase8] = timeline.phases;
	if (phase6 === undefined || phase7 === undefined || phase8 === undefined) {
		throw new RangeError('The timeline has no phase 6, 7 or 8.');
	}
	const cuts = timeline.cues.cutsMs.filter((cut) => cut > phase6.startMs && cut < phase6.endMs);
	const boundaries = [phase6.startMs, ...cuts, phase6.endMs];
	const shotCount = boundaries.length - 1;
	const logStart = Math.log(1 / layout.startFrameHeight);
	const frameShare = Math.min(1, screen.width / FRAME_MIN_ASPECT / Math.max(1, screen.height));
	const logEnd = Math.log(TRACE_END_DIGIT_HEIGHT * frameShare);
	const totalLog = Math.max(0, logEnd - logStart);
	const duration = Math.max(1, phase6.endMs - phase6.startMs);
	const pushShare = cuts.length === 0 ? 1 : PUSH_IN_SHARE;
	const jump = cuts.length === 0 ? 0 : ((1 - pushShare) * totalLog) / cuts.length;

	const shotLogStart = new Float64Array(shotCount);
	const shotLogEnd = new Float64Array(shotCount);
	const shotCyclePeriod = new Float64Array(shotCount);
	let log = logStart;
	for (let shot = 0; shot < shotCount; shot += 1) {
		if (shot > 0) {
			log += jump;
		}
		const shotDuration = (boundaries[shot + 1] ?? 0) - (boundaries[shot] ?? 0);
		shotLogStart[shot] = log;
		log += (pushShare * totalLog * shotDuration) / duration;
		shotLogEnd[shot] = log;
		const size = Math.exp(shotLogStart[shot] ?? logStart);
		shotCyclePeriod[shot] = lerp(
			CYCLE_PERIOD_SMALL_MS,
			CYCLE_PERIOD_LARGE_MS,
			smoothstep(CYCLE_SLOW_FROM, CYCLE_SLOW_TO, size),
		);
	}

	const digitCount = resolved.digitCharIndexes.length;
	const lockRandom = createRandom(hash32(seed, SALT_LOCK));
	const order = shuffled(
		Array.from({ length: digitCount }, (_, index) => index),
		lockRandom,
	);
	const lockTimesInOrder = spreadTimes(
		digitCount,
		timeline.cues.firstLockMs,
		timeline.cues.lastLockMs,
		0.3,
		lockRandom,
	);
	const lockTimes = new Float64Array(digitCount);
	order.forEach((digit, rank) => {
		lockTimes[digit] = lockTimesInOrder[rank] ?? timeline.cues.lastLockMs;
	});

	const charDigit = new Int32Array(resolved.numberChars.length).fill(-1);
	resolved.digitCharIndexes.forEach((charIndex, digit) => {
		charDigit[charIndex] = digit;
	});
	const diveDigit = resolved.content.diveDigitIndex;
	const closeUpFirstChar =
		resolved.digitCharIndexes[Math.max(0, diveDigit - 2)] ?? resolved.diveCharIndex;

	return {
		seed,
		layout,
		ring,
		width: screen.width,
		height: screen.height,
		phase6StartMs: phase6.startMs,
		phase7StartMs: phase7.startMs,
		phase8StartMs: phase8.startMs,
		phase8EndMs: phase8.endMs,
		peakMs: timeline.cues.tunnelPeakMs,
		shotStart: Float64Array.from(boundaries),
		shotLogStart,
		shotLogEnd,
		logStart,
		logEnd,
		shotCyclePeriod,
		lockTimes,
		firstLockMs: timeline.cues.firstLockMs,
		numberChars: resolved.numberChars,
		charDigit,
		diveCharIndex: resolved.diveCharIndex,
		closeUpFirstChar,
	};
}

/** Index of the phase 6 shot at `timeMs` (0 before the first cut). */
export function shotAt(plan: TracePlan, timeMs: number): number {
	const last = plan.shotStart.length - 2;
	for (let shot = last; shot > 0; shot -= 1) {
		if (timeMs >= (plan.shotStart[shot] ?? 0)) {
			return shot;
		}
	}
	return 0;
}

/** Natural logarithm of the digit height fraction at `timeMs` in phase 6. */
export function digitHeightLogAt(plan: TracePlan, timeMs: number): number {
	const shot = shotAt(plan, timeMs);
	const start = plan.shotStart[shot] ?? 0;
	const end = plan.shotStart[shot + 1] ?? start;
	return lerp(
		plan.shotLogStart[shot] ?? plan.logStart,
		plan.shotLogEnd[shot] ?? plan.logEnd,
		progress(start, end, timeMs),
	);
}

/** Framing of the trace world: the dive digit's screen position and the scale. */
export interface TraceCamera {
	/** Pixels per digit height. */
	scale: number;
	/** Screen position of the dive digit's centre. */
	targetX: number;
	targetY: number;
	/** Gap between blocks of four columns, in digit heights. */
	blockGap: number;
	/** Progress of the phase 6 zoom, 0 at the first framing and 1 at the last. */
	zoom: number;
}

export function createTraceCamera(): TraceCamera {
	return { scale: 1, targetX: 0, targetY: 0, blockGap: BLOCK_GAP_START, zoom: 0 };
}

/** Writes the phase 6 framing at `timeMs`. */
export function writeGridCamera(plan: TracePlan, timeMs: number, out: TraceCamera): void {
	const log = digitHeightLogAt(plan, timeMs);
	const span = plan.logEnd - plan.logStart;
	const zoom = span > 0 ? Math.min(1, Math.max(0, (log - plan.logStart) / span)) : 1;
	const startScale = plan.height * Math.exp(plan.logStart);
	const layout = plan.layout;
	const startX = plan.width / 2 + layout.targetX * startScale;
	const startY = (layout.targetY - layout.startFrameTop) * startScale;
	const eased = easeInOutCubic(zoom);
	out.scale = plan.height * Math.exp(log);
	out.targetX = lerp(startX, plan.width * END_TARGET_X, eased);
	out.targetY = lerp(startY, plan.height * END_TARGET_Y, eased);
	out.blockGap = lerp(BLOCK_GAP_START, BLOCK_GAP_END, zoom);
	out.zoom = zoom;
}

/** Writes the phase 7 close-up framing at `timeMs`. */
export function writeCloseUpCamera(plan: TracePlan, timeMs: number, out: TraceCamera): void {
	const layout = plan.layout;
	const firstX = layout.headerCharX[plan.closeUpFirstChar] ?? layout.targetX;
	const left = firstX - layout.headerPitch / 2;
	const right = layout.targetX + layout.headerPitch / 2;
	const spanWidth = Math.max(layout.headerPitch, right - left);
	const baseScale = Math.min(
		(plan.width * CLOSE_UP_MAX_WIDTH) / spanWidth,
		plan.height * CLOSE_UP_DIGIT_HEIGHT,
	);
	const push = 1 + CLOSE_UP_PUSH_IN * progress(plan.phase7StartMs, plan.phase8StartMs, timeMs);
	const scale = baseScale * push;
	const spanCenter = (left + right) / 2;
	out.scale = scale;
	out.targetX = plan.width / 2 + (layout.targetX - spanCenter) * scale;
	out.targetY = plan.height / 2;
	out.blockGap = BLOCK_GAP_END;
	out.zoom = 1;
}

/** Scale factor, relative to the close-up, at which the ring's hole covers the whole screen. */
export function diveCoverZoom(plan: TracePlan, closeUpScale: number): number {
	const halfWidth = plan.width / 2;
	const halfHeight = plan.height / 2;
	const holeWidth = plan.ring.holeHalfWidth * closeUpScale;
	const holeHeight = plan.ring.holeHalfHeight * closeUpScale;
	const needed = Math.sqrt((halfWidth / holeWidth) ** 2 + (halfHeight / holeHeight) ** 2);
	return Math.max(1, needed * 1.1);
}

/** State of the dive and tunnel of phase 8; preallocated and reused. */
export interface DiveState {
	/** Progress of the flight to the ring: 0 at the close-up, 1 when the camera passes through it. */
	entry: number;
	/** Screen position of the centre of the ring's hole. */
	centerX: number;
	centerY: number;
	/** Half axes of the ring's hole on screen. */
	holeHalfWidth: number;
	holeHalfHeight: number;
	/** Tunnel wall brightness, 1 at the peak. */
	brightness: number;
	/** Radius of the black far end, in pixels of the hole's vertical axis. */
	openRadius: number;
	/** Forward travel, which moves the wall texture towards the viewer. */
	travel: number;
}

export function createDiveState(): DiveState {
	return {
		entry: 0,
		centerX: 0,
		centerY: 0,
		holeHalfWidth: 0,
		holeHalfHeight: 0,
		brightness: 0,
		openRadius: 0,
		travel: 0,
	};
}

/** Tunnel brightness at `timeMs`: rises to 1 at the peak, then falls to 0 at the end of phase 8. */
export function tunnelBrightness(plan: TracePlan, timeMs: number): number {
	if (timeMs < plan.phase8StartMs || timeMs >= plan.phase8EndMs) {
		return 0;
	}
	if (timeMs <= plan.peakMs) {
		return lerp(
			TUNNEL_START_BRIGHTNESS,
			1,
			easeInOutCubic(progress(plan.phase8StartMs, plan.peakMs, timeMs)),
		);
	}
	return (1 - progress(plan.peakMs, plan.phase8EndMs, timeMs)) ** 1.6;
}

/**
 * Writes the phase 8 camera and tunnel at `timeMs`. `camera` receives the
 * framing of the number's digits, which fly past as the camera dives.
 */
export function writeDive(
	plan: TracePlan,
	timeMs: number,
	camera: TraceCamera,
	out: DiveState,
): void {
	writeCloseUpCamera(plan, plan.phase8StartMs, camera);
	const closeUpScale = camera.scale;
	const ring = plan.ring;
	const startCenterX = camera.targetX + ring.centerX * closeUpScale;
	const startCenterY = camera.targetY + ring.centerY * closeUpScale;

	const entryTime = plan.phase8StartMs + (plan.peakMs - plan.phase8StartMs) * DIVE_ENTRY_SHARE;
	const entry = easeInQuad(progress(plan.phase8StartMs, entryTime, timeMs));
	const zoom = diveCoverZoom(plan, closeUpScale) ** entry;
	const scale = closeUpScale * zoom;
	const centering = smoothstep(0, 0.6, entry);
	const centerX = lerp(startCenterX, plan.width / 2, centering);
	const centerY = lerp(startCenterY, plan.height / 2, centering);

	camera.scale = scale;
	camera.targetX = centerX - ring.centerX * scale;
	camera.targetY = centerY - ring.centerY * scale;

	const corner = Math.hypot(plan.width / 2, plan.height / 2);
	const openEnd = plan.peakMs + (plan.phase8EndMs - plan.peakMs) * TUNNEL_OPEN_END_SHARE;
	out.entry = entry;
	out.centerX = centerX;
	out.centerY = centerY;
	out.holeHalfWidth = ring.holeHalfWidth * scale;
	out.holeHalfHeight = ring.holeHalfHeight * scale;
	out.brightness = tunnelBrightness(plan, timeMs);
	out.openRadius =
		corner *
		1.2 *
		(ring.holeHalfHeight / Math.max(ring.holeHalfWidth, 1e-6)) *
		easeInQuad(progress(plan.peakMs, openEnd, timeMs));
	out.travel = Math.max(0, timeMs - plan.phase8StartMs) / 1000;
}

/** X of grid column `column` (column 0 is under the dive digit). */
export function columnX(plan: TracePlan, column: number, blockGap: number): number {
	return (
		plan.layout.targetX +
		column * TRACE_COLUMN_PITCH +
		Math.floor(column / TRACE_BLOCK_COLUMNS) * blockGap
	);
}

/** Y of grid row `row`. */
export function rowY(plan: TracePlan, row: number): number {
	return plan.layout.firstRowY + row * TRACE_ROW_PITCH;
}

/** Digit shown by the grid cell at (`column`, `row`) in `shot` at `timeMs`. */
export function cyclingDigit(
	plan: TracePlan,
	column: number,
	row: number,
	shot: number,
	timeMs: number,
): number {
	const period = plan.shotCyclePeriod[shot] ?? CYCLE_PERIOD_SMALL_MS;
	const phase = hashUnit(plan.seed, column, row, SALT_CELL_PHASE) * period;
	const epoch = Math.floor((timeMs + phase) / period);
	return hash32(plan.seed, column, row, epoch, SALT_CELL_DIGIT) % 10;
}

/** Constant brightness of a grid cell relative to the typical trace colour. */
export function cyclingGain(plan: TracePlan, column: number, row: number): number {
	return lerp(CYCLING_GAIN_MIN, CYCLING_GAIN_MAX, hashUnit(plan.seed, column, row, SALT_CELL_GAIN));
}

/** Whether the digit `digit` of the number is found at `timeMs`. */
export function isLocked(plan: TracePlan, digit: number, timeMs: number): boolean {
	return timeMs >= (plan.lockTimes[digit] ?? Number.POSITIVE_INFINITY);
}

/**
 * Brightness of character `charIndex` of the number: 0 while not found,
 * a highlight right after it locks, then 1. Other characters than digits
 * appear with the first lock.
 */
export function numberCharBrightness(plan: TracePlan, charIndex: number, timeMs: number): number {
	const digit = plan.charDigit[charIndex] ?? -1;
	const lockTime = digit < 0 ? plan.firstLockMs : (plan.lockTimes[digit] ?? Infinity);
	if (timeMs < lockTime) {
		return 0;
	}
	return 1 + 0.35 * (1 - smoothstep(0, LOCK_HIGHLIGHT_MS, timeMs - lockTime));
}
