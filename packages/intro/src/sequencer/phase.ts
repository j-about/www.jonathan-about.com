/**
 * Phase lookup for the frame loop. `positionAt` from the shared timeline
 * returns a new object on every call; this lookup returns a number, so a
 * frame can ask for its phase without allocating.
 */
import type { IntroPhaseId, IntroTimeline } from '@jonathan-about/shared/intro';

/** Returned once the last phase has ended. */
export const PHASE_DONE = 0;

/** Phase that contains `timeMs` (times before 0 belong to phase 1), or `PHASE_DONE` after the end. */
export function phaseAt(timeline: IntroTimeline, timeMs: number): IntroPhaseId | typeof PHASE_DONE {
	const clamped = Math.max(0, timeMs);
	const phases = timeline.phases;
	for (let index = 0; index < phases.length; index += 1) {
		const span = phases[index];
		if (span !== undefined && clamped < span.endMs) {
			return span.id;
		}
	}
	return PHASE_DONE;
}

/** Start time of phase `id`. */
export function phaseStartMs(timeline: IntroTimeline, id: IntroPhaseId): number {
	return timeline.phases[id - 1]?.startMs ?? 0;
}
