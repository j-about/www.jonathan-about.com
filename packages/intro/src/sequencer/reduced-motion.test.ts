import { describe, expect, it } from 'vitest';
import {
	REDUCED_MOTION_DURATION_MS,
	REDUCED_MOTION_TITLE_MS,
	reducedMessageTime,
	reducedMotionStateAt,
} from './reduced-motion.ts';

describe('reduced-motion still version', () => {
	it('lasts three seconds', () => {
		expect(REDUCED_MOTION_DURATION_MS).toBe(3000);
		expect(reducedMotionStateAt(3, REDUCED_MOTION_DURATION_MS - 1).done).toBe(false);
		expect(reducedMotionStateAt(3, REDUCED_MOTION_DURATION_MS).done).toBe(true);
	});

	it('shows the name first, then the messages one after another', () => {
		expect(reducedMotionStateAt(3, 0)).toEqual({ showTitle: true, messagesShown: 0, done: false });
		expect(reducedMotionStateAt(3, REDUCED_MOTION_TITLE_MS - 1).showTitle).toBe(true);
		const times = [0, 1, 2].map((index) => reducedMessageTime(index, 3));
		expect(times[0]).toBe(REDUCED_MOTION_TITLE_MS);
		times.forEach((time, index) => {
			expect(time).toBeLessThan(REDUCED_MOTION_DURATION_MS);
			expect(reducedMotionStateAt(3, time - 1).messagesShown).toBe(index);
			expect(reducedMotionStateAt(3, time)).toEqual({
				showTitle: false,
				messagesShown: index + 1,
				done: false,
			});
		});
		const lastShownFor = REDUCED_MOTION_DURATION_MS - (times[2] ?? 0);
		expect(lastShownFor).toBeGreaterThanOrEqual(500);
	});

	it('shows the name for the whole still version when there is no message', () => {
		expect(reducedMotionStateAt(0, 2000)).toEqual({
			showTitle: true,
			messagesShown: 0,
			done: false,
		});
	});
});
