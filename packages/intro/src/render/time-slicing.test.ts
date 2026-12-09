import { describe, expect, it, vi } from 'vitest';
import { eventLoopYield, runInSlices, runToEnd, SLICE_BUDGET_MS } from './time-slicing.ts';

/** Clock that only moves when a step says so. */
function manualClock(): { now: () => number; advance: (ms: number) => void } {
	let time = 0;
	return {
		now: () => time,
		advance: (ms) => {
			time += ms;
		},
	};
}

/** Steps that each take `durations[i]` on `clock` and record their index; the result is the total time. */
function* timedSteps(
	durations: readonly number[],
	clock: { advance: (ms: number) => void },
	ran: number[],
	closed: { value: boolean },
): Generator<void, number, undefined> {
	try {
		for (const [index, duration] of durations.entries()) {
			clock.advance(duration);
			ran.push(index);
			if (index < durations.length - 1) {
				yield;
			}
		}
		return durations.reduce((sum, duration) => sum + duration, 0);
	} finally {
		closed.value = true;
	}
}

describe('runToEnd', () => {
	it('runs every step and returns the result', () => {
		const ran: number[] = [];
		const closed = { value: false };
		const result = runToEnd(timedSteps([1, 2, 3], manualClock(), ran, closed));
		expect(result).toBe(6);
		expect(ran).toEqual([0, 1, 2]);
		expect(closed.value).toBe(true);
	});
});

describe('runInSlices', () => {
	it('ends a slice after the step that spends the budget, and gives the result of runToEnd', async () => {
		const clock = manualClock();
		const ran: number[] = [];
		const slices: number[][] = [];
		const yieldToEventLoop = vi.fn(async (): Promise<void> => {
			slices.push(ran.splice(0));
		});
		const durations = [3, 3, 3, 1, 9, 1, 1, 1, 1, 1, 1, 1];
		const result = await runInSlices(timedSteps(durations, clock, ran, { value: false }), {
			signal: new AbortController().signal,
			now: clock.now,
			yieldToEventLoop,
			budgetMs: 8,
		});
		slices.push(ran.splice(0));
		expect(slices).toEqual([
			[0, 1, 2],
			[3, 4],
			[5, 6, 7, 8, 9, 10, 11],
		]);
		expect(yieldToEventLoop).toHaveBeenCalledTimes(2);
		const reference: number[] = [];
		expect(result).toBe(
			runToEnd(timedSteps(durations, manualClock(), reference, { value: false })),
		);
		expect(slices.flat()).toEqual(reference);
	});

	it('uses SLICE_BUDGET_MS by default', async () => {
		const clock = manualClock();
		const yieldToEventLoop = vi.fn(async (): Promise<void> => {});
		const durations = Array.from({ length: 4 * SLICE_BUDGET_MS }, () => 1);
		await runInSlices(timedSteps(durations, clock, [], { value: false }), {
			signal: new AbortController().signal,
			now: clock.now,
			yieldToEventLoop,
		});
		expect(yieldToEventLoop).toHaveBeenCalledTimes(3);
	});

	it('runs one step per slice with a budget of 0', async () => {
		const clock = manualClock();
		const ran: number[] = [];
		const slices: number[][] = [];
		await runInSlices(timedSteps([1, 0, 2, 0], clock, ran, { value: false }), {
			signal: new AbortController().signal,
			now: clock.now,
			budgetMs: 0,
			yieldToEventLoop: async () => {
				slices.push(ran.splice(0));
			},
		});
		slices.push(ran.splice(0));
		expect(slices).toEqual([[0], [1], [2], [3]]);
	});

	it('stops before the next slice when the signal is aborted, and closes the steps', async () => {
		const clock = manualClock();
		const ran: number[] = [];
		const closed = { value: false };
		const controller = new AbortController();
		const promise = runInSlices(timedSteps([5, 5, 5, 5, 5, 5], clock, ran, closed), {
			signal: controller.signal,
			now: clock.now,
			budgetMs: 8,
			yieldToEventLoop: async () => {
				controller.abort();
			},
		});
		await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
		expect(ran).toEqual([0, 1]);
		expect(closed.value).toBe(true);
	});

	it('runs no step when the signal is already aborted', async () => {
		const clock = manualClock();
		const ran: number[] = [];
		const controller = new AbortController();
		const reason = new Error('cancelled');
		controller.abort(reason);
		await expect(
			runInSlices(timedSteps([1, 1], clock, ran, { value: false }), {
				signal: controller.signal,
				now: clock.now,
				yieldToEventLoop: async () => {},
			}),
		).rejects.toBe(reason);
		expect(ran).toEqual([]);
	});

	it('rejects with the error of a failing step', async () => {
		const failure = new Error('step failed');
		function* failing(): Generator<void, number, undefined> {
			yield;
			throw failure;
		}
		await expect(
			runInSlices(failing(), {
				signal: new AbortController().signal,
				now: () => 0,
				yieldToEventLoop: async () => {},
			}),
		).rejects.toBe(failure);
	});
});

describe('eventLoopYield', () => {
	it('posts a user-visible task with scheduler.postTask when the browser has it', async () => {
		const ran: string[] = [];
		const scheduler = {
			postTask: vi.fn(
				<T>(callback: () => T, _options?: SchedulerPostTaskOptions): Promise<T> =>
					new Promise<T>((resolve) => {
						setTimeout(() => {
							ran.push('task');
							resolve(callback());
						}, 0);
					}),
			),
		};
		const channels = vi.fn();
		class UnusedChannel extends MessageChannel {
			constructor() {
				super();
				channels();
			}
		}
		const yieldToEventLoop = eventLoopYield({ scheduler, MessageChannel: UnusedChannel });
		await yieldToEventLoop();
		expect(ran).toEqual(['task']);
		expect(scheduler.postTask).toHaveBeenCalledTimes(1);
		expect(scheduler.postTask.mock.contexts[0]).toBe(scheduler);
		expect(scheduler.postTask.mock.calls[0]?.[1]).toEqual({ priority: 'user-visible' });
		expect(channels).not.toHaveBeenCalled();
	});

	it('posts a message on a channel otherwise, resolving after the pending microtasks', async () => {
		const channels: MessageChannel[] = [];
		class TrackedChannel extends MessageChannel {
			constructor() {
				super();
				channels.push(this);
			}
		}
		const yieldToEventLoop = eventLoopYield({ MessageChannel: TrackedChannel });
		const order: string[] = [];
		const yielded = yieldToEventLoop().then(() => order.push('yield'));
		queueMicrotask(() => order.push('microtask'));
		await yielded;
		expect(order).toEqual(['microtask', 'yield']);
		await yieldToEventLoop();
		expect(channels).toHaveLength(2);
	});
});
