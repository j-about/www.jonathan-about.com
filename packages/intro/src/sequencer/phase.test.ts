import { computeIntroTimeline, positionAt } from '@jonathan-about/shared/intro';
import { describe, expect, it } from 'vitest';
import { SEED_CONTENT } from '../fixtures/seed-content.ts';
import { PHASE_DONE, phaseAt, phaseStartMs } from './phase.ts';

const timeline = computeIntroTimeline(SEED_CONTENT.timing);

describe('phase lookup', () => {
	it('agrees with positionAt at every phase boundary and in between', () => {
		const times = [-50, 0, timeline.totalMs - 1, timeline.totalMs, timeline.totalMs + 500];
		for (const span of timeline.phases) {
			times.push(span.startMs - 1, span.startMs, (span.startMs + span.endMs) / 2, span.endMs - 1);
		}
		for (let time = 0; time < timeline.totalMs + 100; time += 97) {
			times.push(time);
		}
		for (const time of times) {
			const position = positionAt(timeline, time);
			expect(phaseAt(timeline, time)).toBe(position.done ? PHASE_DONE : position.phase);
		}
	});

	it('gives the start of each phase', () => {
		for (const span of timeline.phases) {
			expect(phaseStartMs(timeline, span.id)).toBe(span.startMs);
		}
	});
});
