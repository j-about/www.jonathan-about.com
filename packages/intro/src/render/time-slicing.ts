/**
 * Long computations split into steps and run in slices of a few
 * milliseconds, yielding to the event loop between slices: each slice after
 * the first runs in a later task of normal priority, so that the input,
 * animation frames and rendering that fall due meanwhile are handled in
 * between.
 *
 * A computation is an iterator, usually a generator: each `next()` runs one
 * step and the last one returns the result. `runToEnd` runs every step at
 * once; `runInSlices` runs steps until the slice budget is spent, then
 * yields. Both run the same steps in the same order, so they give the same
 * result. A step is never interrupted: a slice ends after the step that
 * spends its budget, so the longest slice is the budget plus the longest
 * step.
 */

/** Steps of a computation; the last `next()` returns its result. */
export type Steps<T> = Iterator<void, T, undefined>;

/** Time, in milliseconds, that one slice may spend before yielding. */
export const SLICE_BUDGET_MS = 8;

/** What yielding to the event loop needs from the window. */
export interface YieldHost {
	readonly scheduler?: Pick<Scheduler, 'postTask'>;
	readonly MessageChannel: typeof MessageChannel;
}

/** Options of the tasks posted by `eventLoopYield`. */
const CONTINUATION_TASK: SchedulerPostTaskOptions = { priority: 'user-visible' };

function nothing(): void {}

/**
 * Returns a function whose promise resolves in a later task of `host`, of
 * the normal priority of ordinary tasks, so that the input, animation
 * frames and rendering that are due run before it: a task posted with
 * `scheduler.postTask` at the `user-visible` priority where the browser has
 * it, otherwise a message posted on a new `MessageChannel`, which is queued
 * as a task at once, without the minimum delay of nested timeouts. The
 * channel is closed when its message arrives.
 */
export function eventLoopYield(host: YieldHost): () => Promise<void> {
	const scheduler = host.scheduler;
	if (scheduler !== undefined && typeof scheduler.postTask === 'function') {
		return () => scheduler.postTask(nothing, CONTINUATION_TASK);
	}
	const Channel = host.MessageChannel;
	return () =>
		new Promise<void>((resolve) => {
			const channel = new Channel();
			channel.port1.onmessage = (): void => {
				channel.port1.close();
				resolve();
			};
			channel.port2.postMessage(null);
		});
}

/** Runs every step at once and returns the result. */
export function runToEnd<T>(steps: Steps<T>): T {
	for (;;) {
		const result = steps.next();
		if (result.done === true) {
			return result.value;
		}
	}
}

export interface SliceOptions {
	/** Stops the computation before its next slice; the promise then rejects with the signal's reason. */
	readonly signal: AbortSignal;
	/** Resolves in a later task (see `eventLoopYield`). */
	readonly yieldToEventLoop: () => Promise<void>;
	/** Current time in milliseconds. */
	readonly now: () => number;
	/** Time one slice may spend, `SLICE_BUDGET_MS` by default; with 0, each slice runs one step. */
	readonly budgetMs?: number;
}

/**
 * Runs the steps in slices of `budgetMs` and resolves with the result. The
 * first slice runs at once. When the computation ends, completes or not,
 * the iterator is closed, which runs the `finally` blocks of a generator.
 *
 * @throws the reason of `options.signal` when it is aborted before the last slice.
 */
export async function runInSlices<T>(steps: Steps<T>, options: SliceOptions): Promise<T> {
	const { signal, yieldToEventLoop, now } = options;
	const budgetMs = options.budgetMs ?? SLICE_BUDGET_MS;
	try {
		for (;;) {
			signal.throwIfAborted();
			const deadline = now() + budgetMs;
			let result = steps.next();
			while (result.done !== true && now() < deadline) {
				result = steps.next();
			}
			if (result.done === true) {
				return result.value;
			}
			await yieldToEventLoop();
		}
	} finally {
		steps.return?.();
	}
}
