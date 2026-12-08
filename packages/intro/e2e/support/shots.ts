/**
 * Times of the reference screenshots, derived from the timeline of the seed
 * content so that they follow any change of a duration or a cue.
 */
import {
	computeIntroTimeline,
	type IntroPhaseId,
	type IntroTimeline,
} from '@jonathan-about/shared/intro';
import { SEED_CONTENT } from '../../src/fixtures/seed-content.ts';

export interface Shot {
	/** File name without extension, ordered by time. */
	readonly name: string;
	/** Intro time in milliseconds (integer, because the page clock counts whole milliseconds). */
	readonly timeMs: number;
	readonly phase: IntroPhaseId;
}

export const SEED_TIMELINE: IntroTimeline = computeIntroTimeline(SEED_CONTENT.timing);

function span(timeline: IntroTimeline, id: IntroPhaseId): { startMs: number; endMs: number } {
	const phase = timeline.phases[id - 1];
	if (phase === undefined) {
		throw new Error(`Phase ${id} is missing.`);
	}
	return phase;
}

function middle(timeline: IntroTimeline, id: IntroPhaseId): number {
	const { startMs, endMs } = span(timeline, id);
	return Math.round((startMs + endMs) / 2);
}

/** Every reference moment of the animated sequence, in time order. */
export function referenceShots(timeline: IntroTimeline = SEED_TIMELINE): Shot[] {
	const { cues, messages } = timeline;
	const first = messages[0];
	const last = messages.at(-1);
	if (first === undefined || last === undefined) {
		throw new Error('The seed content has no boot message.');
	}
	const shots: { name: string; timeMs: number; phase: IntroPhaseId }[] = [
		{ name: 'p1-mid', timeMs: middle(timeline, 1), phase: 1 },
		{ name: 'p2-mid', timeMs: middle(timeline, 2), phase: 2 },
		{ name: 'p3-letters-in-end+200', timeMs: cues.lettersInEndMs + 200, phase: 3 },
		{ name: 'p4-mid', timeMs: middle(timeline, 4), phase: 4 },
		{
			name: 'p5-message1-typing',
			timeMs: Math.round((first.startMs + first.typingEndMs) / 2),
			phase: 5,
		},
		{
			name: `p5-message${messages.length}-hold`,
			timeMs: Math.round((last.typingEndMs + last.endMs) / 2),
			phase: 5,
		},
		{ name: 'p6-start+100', timeMs: span(timeline, 6).startMs + 100, phase: 6 },
		{ name: 'p6-first-lock+200', timeMs: cues.firstLockMs + 200, phase: 6 },
		...cues.cutsMs.map((cut, index) => ({
			name: `p6-cut${index + 1}+150`,
			timeMs: cut + 150,
			phase: 6 as const,
		})),
		{ name: 'p6-last-lock+150', timeMs: cues.lastLockMs + 150, phase: 6 },
		{ name: 'p7-mid', timeMs: middle(timeline, 7), phase: 7 },
		{
			name: 'p8-dive',
			timeMs: Math.round((span(timeline, 8).startMs + cues.tunnelPeakMs) / 2),
			phase: 8,
		},
		{ name: 'p8-peak', timeMs: cues.tunnelPeakMs, phase: 8 },
		{ name: 'p8-end-100', timeMs: span(timeline, 8).endMs - 100, phase: 8 },
		{ name: 'p9-mid', timeMs: middle(timeline, 9), phase: 9 },
		{ name: 'p10-start+300', timeMs: span(timeline, 10).startMs + 300, phase: 10 },
		{ name: 'p10-end-100', timeMs: span(timeline, 10).endMs - 100, phase: 10 },
	];
	shots.sort((a, b) => a.timeMs - b.timeMs);
	return shots.map((shot, index) => ({
		...shot,
		name: `${String(index + 1).padStart(2, '0')}-${shot.name}`,
	}));
}

/** The shots whose names (without the order prefix) are listed, in time order. */
export function pickShots(
	names: readonly string[],
	timeline: IntroTimeline = SEED_TIMELINE,
): Shot[] {
	return referenceShots(timeline).filter((shot) => names.includes(shot.name.slice(3)));
}
