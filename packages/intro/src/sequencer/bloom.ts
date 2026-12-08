/**
 * Phase 10: a small cool-white point of light appears slightly off-centre,
 * blooms into a flare with a horizontal streak, and the intro layer fades
 * out from the terminal-fade cue so that the page underneath (the terminal)
 * fades in. Intensity rises once and falls once: a single, smooth luminance
 * change.
 */
import type { IntroTimeline } from '@jonathan-about/shared/intro';
import { lerp, progress, smoothstep } from './math.ts';

/** Position of the point of light, as fractions of the screen. */
export const BLOOM_X = 0.535;
export const BLOOM_Y = 0.47;
/** Radius of the point at its appearance, in CSS pixels, and of the flare, as a fraction of the screen height. */
const POINT_RADIUS_PX = 1.5;
const FLARE_RADIUS = 0.11;
/** Length of the horizontal streak at its widest, as a fraction of the screen width. */
const STREAK_LENGTH = 0.45;
/** Share of the time before the terminal fade over which the light reaches full intensity. */
const RISE_SHARE = 0.6;

export interface BloomPlan {
	readonly startMs: number;
	readonly endMs: number;
	readonly fadeStartMs: number;
}

export function createBloomPlan(timeline: IntroTimeline): BloomPlan {
	const phase10 = timeline.phases[9];
	if (phase10 === undefined) {
		throw new RangeError('The timeline has no phase 10.');
	}
	return {
		startMs: phase10.startMs,
		endMs: phase10.endMs,
		fadeStartMs: timeline.cues.terminalFadeStartMs,
	};
}

/** State of the light; preallocated and reused. */
export interface BloomState {
	active: boolean;
	/** Centre of the light, as fractions of the screen. */
	x: number;
	y: number;
	/** Radius of the core, in CSS pixels. */
	radius: number;
	/** Half length of the horizontal streak, in CSS pixels. */
	streak: number;
	/** Overall intensity, 1 at the brightest. */
	intensity: number;
	/** Opacity of the whole intro layer: 1, then 0 at the end as the terminal fades in. */
	layerOpacity: number;
}

export function createBloomState(): BloomState {
	return {
		active: false,
		x: BLOOM_X,
		y: BLOOM_Y,
		radius: 0,
		streak: 0,
		intensity: 0,
		layerOpacity: 1,
	};
}

export function writeBloom(
	plan: BloomPlan,
	width: number,
	height: number,
	timeMs: number,
	out: BloomState,
): void {
	out.active = timeMs >= plan.startMs && timeMs < plan.endMs;
	out.x = BLOOM_X;
	out.y = BLOOM_Y;
	if (!out.active) {
		out.intensity = 0;
		out.radius = 0;
		out.streak = 0;
		out.layerOpacity = timeMs >= plan.endMs ? 0 : 1;
		return;
	}
	const riseEnd = plan.startMs + (plan.fadeStartMs - plan.startMs) * RISE_SHARE;
	const growth = smoothstep(plan.startMs, plan.fadeStartMs, timeMs);
	const rise = smoothstep(plan.startMs, Math.max(riseEnd, plan.startMs + 1), timeMs);
	const decay = 1 - progress(plan.fadeStartMs, plan.endMs, timeMs);
	out.radius = lerp(POINT_RADIUS_PX, height * FLARE_RADIUS, growth);
	out.streak = width * STREAK_LENGTH * growth;
	out.intensity = rise * decay * decay;
	out.layerOpacity = 1 - smoothstep(plan.fadeStartMs, plan.endMs, timeMs);
}
