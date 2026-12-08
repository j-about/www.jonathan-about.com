/**
 * The complete plan of one intro: every per-phase plan, built once from the
 * content, the layout and the seed, plus the sound cues. Every state the
 * renderers draw is a pure function of this plan and a time.
 */
import type { IntroPhaseId } from '@jonathan-about/shared/intro';
import type { ResolvedContent } from '../content.ts';
import type { IntroLayout } from '../layout.ts';
import { type BloomPlan, createBloomPlan } from './bloom.ts';
import { createRainPlan, type RainPlan } from './rain.ts';
import { createTerminalPlan, type TerminalPlan } from './terminal.ts';
import { createTitlePlan, type TitlePlan } from './title.ts';
import { createTracePlan, DEFAULT_RING, type RingGeometry, type TracePlan } from './trace.ts';

/** Length of the crackle played on each hard cut. */
export const CUT_CRACKLE_MS = 260;

export const CUE_TICK = 0;
export const CUE_CRACKLE = 1;
export type CueKind = typeof CUE_TICK | typeof CUE_CRACKLE;

/** Sound cues in time order, as parallel arrays so that the frame loop reads them without allocating. */
export interface SoundCues {
	readonly count: number;
	readonly times: Float64Array;
	readonly kinds: Uint8Array;
	/** Crackle duration in milliseconds (0 for ticks). */
	readonly durations: Float64Array;
}

export interface IntroPlan {
	readonly seed: number;
	readonly resolved: ResolvedContent;
	readonly layout: IntroLayout;
	readonly rain: RainPlan;
	readonly title: TitlePlan;
	readonly terminal: TerminalPlan;
	readonly trace: TracePlan;
	readonly bloom: BloomPlan;
	readonly cues: SoundCues;
}

function phaseStart(resolved: ResolvedContent, id: IntroPhaseId): number {
	return resolved.timeline.phases[id - 1]?.startMs ?? 0;
}

/**
 * Sound cues: a tick for every burst of typed characters, a crackle at the
 * start of phase 6 and at every cut, and one crackle from the close-up of
 * phase 7 to the tunnel peak of phase 8.
 */
export function createSoundCues(resolved: ResolvedContent, terminal: TerminalPlan): SoundCues {
	const cues: { time: number; kind: CueKind; duration: number }[] = [];
	for (const message of terminal.messages) {
		let previous = Number.NEGATIVE_INFINITY;
		for (const time of message.revealTimes) {
			if (time !== previous) {
				cues.push({ time, kind: CUE_TICK, duration: 0 });
				previous = time;
			}
		}
	}
	const { timeline } = resolved;
	const phase6 = phaseStart(resolved, 6);
	cues.push({ time: phase6, kind: CUE_CRACKLE, duration: CUT_CRACKLE_MS });
	for (const cut of timeline.cues.cutsMs) {
		if (cut > phase6) {
			cues.push({ time: cut, kind: CUE_CRACKLE, duration: CUT_CRACKLE_MS });
		}
	}
	const phase7 = phaseStart(resolved, 7);
	cues.push({
		time: phase7,
		kind: CUE_CRACKLE,
		duration: Math.max(CUT_CRACKLE_MS, timeline.cues.tunnelPeakMs - phase7),
	});
	cues.sort((a, b) => a.time - b.time);
	return {
		count: cues.length,
		times: Float64Array.from(cues, (cue) => cue.time),
		kinds: Uint8Array.from(cues, (cue) => cue.kind),
		durations: Float64Array.from(cues, (cue) => cue.duration),
	};
}

export function createIntroPlan(
	resolved: ResolvedContent,
	layout: IntroLayout,
	seed: number,
	ring: RingGeometry = DEFAULT_RING,
): IntroPlan {
	const { timeline } = resolved;
	const terminal = createTerminalPlan(
		timeline,
		resolved.content.timing.cursorBlinkHalfPeriodMs,
		seed,
	);
	return {
		seed,
		resolved,
		layout,
		rain: createRainPlan(layout.rain, timeline, seed),
		title: createTitlePlan(resolved.titleLetterCount, timeline, seed),
		terminal,
		trace: createTracePlan(
			resolved,
			layout.trace,
			timeline,
			{ width: layout.width, height: layout.height },
			seed,
			ring,
		),
		bloom: createBloomPlan(timeline),
		cues: createSoundCues(resolved, terminal),
	};
}
