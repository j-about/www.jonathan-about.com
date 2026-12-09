/**
 * Responsiveness while the intro prepares its glyphs: the intro started on
 * the real clock with the CPU slowed four times, at 1280 × 720. For the
 * WebGL and the Canvas 2D renderer, it records the tasks over 50 ms (Long
 * Tasks API) and the animation frames of five starts without any input,
 * then of five starts while a key is pressed every 50 ms through the
 * DevTools protocol, so that the key events are trusted and timed like real
 * ones, with the duration of every keydown (Event Timing, which reports
 * durations from 16 ms). It writes them to
 * `docs/measurements/intro-preparation.json`, and fails when the median of
 * the starts without input goes `MAX_FRAME_GAP_MS` or longer without an
 * animation frame from the first yield of the preparation, from which its
 * slices run between frames.
 *
 * The engine is created in the task that starts the intro; the preparation
 * runs from the end of that task until `IntroEngine.ready`, while the frame
 * loop draws black frames; the frames drawn with the glyphs follow. A long
 * task is counted as a frame when an animation-frame callback ran in it. As
 * with the frame times, WebGL runs on SwiftShader, so the numbers describe a
 * slow machine without a GPU.
 */
import { writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { type BrowserContext, type CDPSession, expect, test } from '@playwright/test';
import type { StartTimes } from '../harness/api.ts';
import { SEED_FIXTURE_SEED } from '../src/fixtures/seed-content.ts';
import { reportJson } from './support/report-json.ts';

const CPU_SLOWDOWN = 4;
const RUNS = 5;
const KEY_INTERVAL_MS = 50;
/**
 * Bound of the longest time without an animation-frame callback from the
 * first yield of a preparation without input, in the median start, which a
 * start slowed down by other processes does not move. Chromium runs tasks of
 * a higher priority than rendering, such as the continuations of
 * `scheduler.yield()`, ahead of it until it has waited about 100 ms.
 */
const MAX_FRAME_GAP_MS = 100;
/** How long after `ready` the first frames drawn with the glyphs are watched. */
const AFTER_READY_MS = 1000;
const RENDERERS = ['webgl', 'canvas2d'] as const;
const REPORT = fileURLToPath(
	new URL('../../../docs/measurements/intro-preparation.json', import.meta.url),
);

type Renderer = (typeof RENDERERS)[number];

interface TaskTiming {
	readonly start: number;
	readonly duration: number;
}

/** What the page records from its start, filled by `recordPerformance`. */
interface PerformanceLog {
	readonly longTasks: TaskTiming[];
	/** Event Timing entries of keydowns (from 16 ms, and the first input whatever its duration). */
	readonly keydownTimings: TaskTiming[];
	/** `timeStamp` of every keydown the document received. */
	readonly keydowns: number[];
	/** Page time at which each animation-frame callback started. */
	readonly frames: number[];
	/** Page time of every call of `scheduler.postTask`, with which the preparation yields. */
	readonly yields: number[];
}

declare global {
	interface Window {
		performanceLog: PerformanceLog;
	}
}

/** Runs in the page before its scripts. */
function recordPerformance(): void {
	const log: PerformanceLog = {
		longTasks: [],
		keydownTimings: [],
		keydowns: [],
		frames: [],
		yields: [],
	};
	window.performanceLog = log;
	new PerformanceObserver((list) => {
		for (const entry of list.getEntries()) {
			log.longTasks.push({ start: entry.startTime, duration: entry.duration });
		}
	}).observe({ type: 'longtask', buffered: true });
	const keydownTimings = (list: PerformanceObserverEntryList): void => {
		for (const entry of list.getEntries()) {
			const known = log.keydownTimings.some((timing) => timing.start === entry.startTime);
			if (entry.name === 'keydown' && !known) {
				log.keydownTimings.push({ start: entry.startTime, duration: entry.duration });
			}
		}
	};
	/** The DOM library of TypeScript does not declare the `durationThreshold` option of Event Timing. */
	const eventOptions: PerformanceObserverInit & { readonly durationThreshold: number } = {
		type: 'event',
		durationThreshold: 16,
		buffered: true,
	};
	new PerformanceObserver(keydownTimings).observe(eventOptions);
	new PerformanceObserver(keydownTimings).observe({ type: 'first-input', buffered: true });
	document.addEventListener('keydown', (event) => log.keydowns.push(event.timeStamp), {
		capture: true,
	});
	const requestAnimationFrame = window.requestAnimationFrame.bind(window);
	window.requestAnimationFrame = (callback) =>
		requestAnimationFrame((time) => {
			log.frames.push(performance.now());
			callback(time);
		});
	const scheduler = window.scheduler;
	const postTask = scheduler.postTask.bind(scheduler);
	Object.defineProperty(scheduler, 'postTask', {
		configurable: true,
		value: <T>(callback: () => T, options?: SchedulerPostTaskOptions): Promise<T> => {
			log.yields.push(performance.now());
			return postTask(callback, options);
		},
	});
}

interface Run {
	/** From the end of the creation of the engine to `ready`. */
	readonly preparationMs: number;
	/** The task that created the engine, when it took over 50 ms. */
	readonly creationTaskMs: number | null;
	/** Tasks over 50 ms of the preparation itself (no frame in them). */
	readonly preparationTasksMs: number[];
	/** Frames over 50 ms drawn during the preparation. */
	readonly preparationFramesMs: number[];
	/** Tasks over 50 ms that started in the second after `ready`. */
	readonly afterReadyTasksMs: number[];
	/** Animation-frame callbacks during the preparation. */
	readonly frames: number;
	/**
	 * Longest time without an animation-frame callback, from the end of the
	 * creation of the engine to the first callback after `ready`.
	 */
	readonly longestFrameGapMs: number;
	/** The same from the first yield of the preparation, before its first slice. */
	readonly longestFrameGapInSlicesMs: number;
}

interface KeyRun extends Run {
	/** Keydowns whose time stamp falls in the preparation. */
	readonly keydowns: number;
	/** Durations of those keydowns; `null` where Event Timing reported none (under 16 ms). */
	readonly keydownDurationsMs: (number | null)[];
	/** Longest keydown of the second after `ready`, or `null` when all were under 16 ms. */
	readonly longestKeydownAfterReadyMs: number | null;
}

/** What the page recorded of one start. */
interface Start {
	readonly times: StartTimes;
	readonly log: PerformanceLog;
}

function round(value: number): number {
	return Number(value.toFixed(1));
}

function longest(values: readonly (number | null)[]): number | null {
	const known = values.filter((value): value is number => value !== null);
	return known.length === 0 ? null : Math.max(...known);
}

function median(values: readonly number[]): number {
	const sorted = values.toSorted((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);
	const upper = sorted[middle] ?? Number.NaN;
	return sorted.length % 2 === 1 ? upper : ((sorted[middle - 1] ?? Number.NaN) + upper) / 2;
}

function shortest(values: readonly (number | null)[]): number | null {
	const known = values.filter((value): value is number => value !== null);
	return known.length === 0 ? null : Math.min(...known);
}

/** Presses a key every `KEY_INTERVAL_MS`, whether or not the page has handled the last one. */
function pressKeys(session: CDPSession): { stop(): Promise<void> } {
	const key = { key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65 };
	const sent: Promise<unknown>[] = [];
	let pressing = true;
	const loop = (async (): Promise<void> => {
		while (pressing) {
			sent.push(
				session.send('Input.dispatchKeyEvent', { type: 'keyDown', text: 'a', ...key }),
				session.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key }),
			);
			await delay(KEY_INTERVAL_MS);
		}
	})();
	return {
		async stop(): Promise<void> {
			pressing = false;
			await loop;
			await Promise.all(sent);
		},
	};
}

/** Starts the intro in a new page and records it until a second after `ready`. */
async function recordStart(
	context: BrowserContext,
	renderer: Renderer,
	pressingKeys: boolean,
): Promise<Start> {
	const page = await context.newPage();
	try {
		await page.addInitScript(recordPerformance);
		const session = await context.newCDPSession(page);
		await session.send('Emulation.setCPUThrottlingRate', { rate: CPU_SLOWDOWN });
		await page.goto(`/?autostart=0&renderer=${renderer}&seed=${SEED_FIXTURE_SEED}`);
		const keys = pressingKeys ? pressKeys(session) : null;
		await page.evaluate(() => {
			void window.introHarness.start();
		});
		await page.waitForFunction(
			() => !Number.isNaN(window.introHarness.startTimes?.ready ?? Number.NaN),
			null,
			{ polling: 100, timeout: 60_000 },
		);
		await delay(AFTER_READY_MS);
		await keys?.stop();
		const { times, log } = await page.evaluate(() => ({
			times: window.introHarness.startTimes,
			log: window.performanceLog,
		}));
		await session.send('Emulation.setCPUThrottlingRate', { rate: 1 });
		if (times === null) {
			throw new Error('The harness lost the times of the start.');
		}
		return { times, log };
	} finally {
		await page.close();
	}
}

function during(from: number, to: number): (time: number) => boolean {
	return (time) => time >= from && time < to;
}

/** Longest time without an animation-frame callback from `from` to the first callback after `ready`. */
function longestFrameGap(frames: readonly number[], from: number, ready: number): number {
	const end = frames.find((frame) => frame >= ready) ?? ready;
	const marks = [from, ...frames.filter((frame) => frame > from && frame < ready), end];
	return round(Math.max(...marks.slice(1).map((mark, index) => mark - (marks[index] ?? mark))));
}

function analyse({ times, log }: Start): Run {
	const isFrame = (task: TaskTiming): boolean =>
		log.frames.some((frame) => frame >= task.start && frame <= task.start + task.duration);
	const inPreparation = during(times.created, times.ready);
	const afterReady = during(times.ready, times.ready + AFTER_READY_MS);
	const preparationTasks = log.longTasks.filter((task) => inPreparation(task.start));
	const creationTask = log.longTasks.find(
		(task) => task.start <= times.creating && task.start + task.duration >= times.created,
	);
	const firstYield = log.yields.find((time) => time >= times.created);
	if (firstYield === undefined) {
		throw new Error('The preparation did not yield with scheduler.postTask.');
	}
	return {
		preparationMs: round(times.ready - times.created),
		creationTaskMs: creationTask === undefined ? null : round(creationTask.duration),
		preparationTasksMs: preparationTasks
			.filter((task) => !isFrame(task))
			.map((task) => round(task.duration)),
		preparationFramesMs: preparationTasks.filter(isFrame).map((task) => round(task.duration)),
		afterReadyTasksMs: log.longTasks
			.filter((task) => afterReady(task.start))
			.map((task) => round(task.duration)),
		frames: log.frames.filter(inPreparation).length,
		longestFrameGapMs: longestFrameGap(log.frames, times.created, times.ready),
		longestFrameGapInSlicesMs: longestFrameGap(log.frames, firstYield, times.ready),
	};
}

function analyseKeys(start: Start): KeyRun {
	const { times, log } = start;
	const durationOf = (stamp: number): number | null =>
		log.keydownTimings.find((timing) => Math.abs(timing.start - stamp) < 0.5)?.duration ?? null;
	const preparationKeydowns = log.keydowns.filter(during(times.created, times.ready));
	const afterReady = during(times.ready, times.ready + AFTER_READY_MS);
	return {
		...analyse(start),
		keydowns: preparationKeydowns.length,
		keydownDurationsMs: preparationKeydowns.map(durationOf),
		longestKeydownAfterReadyMs: longest(log.keydowns.filter(afterReady).map(durationOf)),
	};
}

function summarise(runs: readonly Run[]): Record<string, number | null> {
	const preparation = runs.map((run) => run.preparationMs);
	const frames = runs.map((run) => run.frames);
	const gaps = runs.map((run) => run.longestFrameGapMs);
	const gapsInSlices = runs.map((run) => run.longestFrameGapInSlicesMs);
	return {
		preparationMsMin: Math.min(...preparation),
		preparationMsMax: Math.max(...preparation),
		creationTaskMsMin: shortest(runs.map((run) => run.creationTaskMs)),
		creationTaskMsMax: longest(runs.map((run) => run.creationTaskMs)),
		longestPreparationTaskMs: longest(runs.flatMap((run) => run.preparationTasksMs)),
		longestPreparationFrameMs: longest(runs.flatMap((run) => run.preparationFramesMs)),
		longestTaskAfterReadyMs: longest(runs.flatMap((run) => run.afterReadyTasksMs)),
		framesDuringPreparationMin: Math.min(...frames),
		framesDuringPreparationMax: Math.max(...frames),
		longestFrameGapMsMin: Math.min(...gaps),
		longestFrameGapMsMax: Math.max(...gaps),
		longestFrameGapInSlicesMsMin: Math.min(...gapsInSlices),
		longestFrameGapInSlicesMsMedian: median(gapsInSlices),
		longestFrameGapInSlicesMsMax: Math.max(...gapsInSlices),
	};
}

function summariseKeys(runs: readonly KeyRun[]): Record<string, number | null> {
	return {
		...summarise(runs),
		keydownsDuringPreparation: runs.reduce((sum, run) => sum + run.keydowns, 0),
		longestKeydownDuringPreparationMs: longest(runs.flatMap((run) => run.keydownDurationsMs)),
		longestKeydownAfterReadyMs: longest(runs.map((run) => run.longestKeydownAfterReadyMs)),
	};
}

test('long tasks, animation frames and keydown durations while the glyphs are prepared', async ({
	context,
	browser,
}) => {
	test.setTimeout(5 * 60_000);
	const renderers: Record<string, unknown> = {};
	const gaps: Record<string, number[]> = {};
	for (const renderer of RENDERERS) {
		const withoutInput: Run[] = [];
		for (let run = 0; run < RUNS; run += 1) {
			withoutInput.push(analyse(await recordStart(context, renderer, false)));
		}
		const withKeys: KeyRun[] = [];
		for (let run = 0; run < RUNS; run += 1) {
			withKeys.push(analyseKeys(await recordStart(context, renderer, true)));
		}
		expect(withKeys.every((run) => run.keydowns > 0)).toBe(true);
		gaps[renderer] = withoutInput.map((run) => run.longestFrameGapInSlicesMs);
		renderers[renderer] = {
			withoutInput: { summary: summarise(withoutInput), runs: withoutInput },
			withKeys: { summary: summariseKeys(withKeys), runs: withKeys },
		};
	}
	writeFileSync(
		REPORT,
		reportJson({
			description:
				'Tasks over 50 ms, animation frames and keydown durations while the intro (seed content, seed 1999) prepares its glyphs, at 1280 × 720, device pixel ratio 1, real clock, CPU slowed 4× with Emulation.setCPUThrottlingRate: five starts per renderer without any input, then five while a key is pressed every 50 ms with Input.dispatchKeyEvent. Creation: the task that creates the engine. Preparation: from the end of that task to IntroEngine.ready; its tasks are split into tasks of the preparation itself and frames (tasks in which an animation-frame callback ran). Frames: animation-frame callbacks during the preparation; frame gap: the longest time without one, from the end of the creation to the first callback after ready; frame gap in slices: the same from the first yield of the preparation (scheduler.postTask), before its first slice, which must stay under maxFrameGapMs in the median start without input. After ready: the following second, in which the first frames are drawn with the glyphs. Keydown durations come from Event Timing, which reports none under 16 ms. Milliseconds; null where no task or keydown reached the threshold.',
			method: 'packages/intro/e2e/preparation.spec.ts',
			browser: `Chromium ${browser.version()} headless, WebGL on SwiftShader`,
			cpuSlowdown: CPU_SLOWDOWN,
			keyIntervalMs: KEY_INTERVAL_MS,
			maxFrameGapMs: MAX_FRAME_GAP_MS,
			renderers,
		}),
	);
	for (const renderer of RENDERERS) {
		expect(median(gaps[renderer] ?? []), `median longest frame gap with ${renderer}`).toBeLessThan(
			MAX_FRAME_GAP_MS,
		);
	}
});
