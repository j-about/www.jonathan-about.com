/**
 * Responsiveness while the intro prepares its glyphs: the intro started on
 * the real clock with the CPU slowed four times, at 1280 × 720, while a key
 * is pressed every 50 ms through the DevTools protocol, so that the key
 * events are trusted and timed like real ones. For the WebGL and the Canvas
 * 2D renderer, five starts each, it records the tasks over 50 ms (Long Tasks
 * API) and the duration of every keydown (Event Timing, which reports
 * durations from 16 ms), and writes them to
 * `docs/measurements/intro-preparation.json`.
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
import '../harness/api.ts';
import { SEED_FIXTURE_SEED } from '../src/fixtures/seed-content.ts';
import { reportJson } from './support/report-json.ts';

const CPU_SLOWDOWN = 4;
const RUNS = 5;
const KEY_INTERVAL_MS = 50;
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
}

declare global {
	interface Window {
		performanceLog: PerformanceLog;
	}
}

/** Runs in the page before its scripts. */
function recordPerformance(): void {
	const log: PerformanceLog = { longTasks: [], keydownTimings: [], keydowns: [], frames: [] };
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
	/** Keydowns whose time stamp falls in the preparation. */
	readonly keydowns: number;
	/** Durations of those keydowns; `null` where Event Timing reported none (under 16 ms). */
	readonly keydownDurationsMs: (number | null)[];
	/** Longest keydown of the second after `ready`, or `null` when all were under 16 ms. */
	readonly longestKeydownAfterReadyMs: number | null;
}

function round(value: number): number {
	return Number(value.toFixed(1));
}

function longest(values: readonly (number | null)[]): number | null {
	const known = values.filter((value): value is number => value !== null);
	return known.length === 0 ? null : Math.max(...known);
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

async function measureStart(context: BrowserContext, renderer: Renderer): Promise<Run> {
	const page = await context.newPage();
	try {
		await page.addInitScript(recordPerformance);
		const session = await context.newCDPSession(page);
		await session.send('Emulation.setCPUThrottlingRate', { rate: CPU_SLOWDOWN });
		await page.goto(`/?autostart=0&renderer=${renderer}&seed=${SEED_FIXTURE_SEED}`);
		const keys = pressKeys(session);
		await page.evaluate(() => {
			void window.introHarness.start();
		});
		await page.waitForFunction(
			() => !Number.isNaN(window.introHarness.startTimes?.ready ?? Number.NaN),
			null,
			{ polling: 100, timeout: 60_000 },
		);
		await delay(AFTER_READY_MS);
		await keys.stop();
		const { times, log } = await page.evaluate(() => ({
			times: window.introHarness.startTimes,
			log: window.performanceLog,
		}));
		await session.send('Emulation.setCPUThrottlingRate', { rate: 1 });
		if (times === null) {
			throw new Error('The harness lost the times of the start.');
		}
		const durationOf = (stamp: number): number | null =>
			log.keydownTimings.find((timing) => Math.abs(timing.start - stamp) < 0.5)?.duration ?? null;
		const isFrame = (task: TaskTiming): boolean =>
			log.frames.some((frame) => frame >= task.start && frame <= task.start + task.duration);
		const during = (from: number, to: number) => (start: number) => start >= from && start < to;
		const inPreparation = during(times.created, times.ready);
		const afterReady = during(times.ready, times.ready + AFTER_READY_MS);
		const preparationTasks = log.longTasks.filter((task) => inPreparation(task.start));
		const preparationKeydowns = log.keydowns.filter(inPreparation);
		const creationTask = log.longTasks.find(
			(task) => task.start <= times.creating && task.start + task.duration >= times.created,
		);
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
			keydowns: preparationKeydowns.length,
			keydownDurationsMs: preparationKeydowns.map(durationOf),
			longestKeydownAfterReadyMs: longest(log.keydowns.filter(afterReady).map(durationOf)),
		};
	} finally {
		await page.close();
	}
}

function summarise(runs: readonly Run[]): Record<string, number | null> {
	const preparation = runs.map((run) => run.preparationMs);
	return {
		preparationMsMin: Math.min(...preparation),
		preparationMsMax: Math.max(...preparation),
		longestCreationTaskMs: longest(runs.map((run) => run.creationTaskMs)),
		longestPreparationTaskMs: longest(runs.flatMap((run) => run.preparationTasksMs)),
		longestPreparationFrameMs: longest(runs.flatMap((run) => run.preparationFramesMs)),
		longestTaskAfterReadyMs: longest(runs.flatMap((run) => run.afterReadyTasksMs)),
		keydownsDuringPreparation: runs.reduce((sum, run) => sum + run.keydowns, 0),
		longestKeydownDuringPreparationMs: longest(runs.flatMap((run) => run.keydownDurationsMs)),
		longestKeydownAfterReadyMs: longest(runs.map((run) => run.longestKeydownAfterReadyMs)),
	};
}

test('long tasks and keydown durations while the glyphs are prepared', async ({
	context,
	browser,
}) => {
	test.setTimeout(5 * 60_000);
	const renderers: Record<string, { summary: Record<string, number | null>; runs: Run[] }> = {};
	for (const renderer of RENDERERS) {
		const runs: Run[] = [];
		for (let run = 0; run < RUNS; run += 1) {
			runs.push(await measureStart(context, renderer));
		}
		expect(runs.every((run) => run.keydowns > 0)).toBe(true);
		renderers[renderer] = { summary: summarise(runs), runs };
	}
	writeFileSync(
		REPORT,
		reportJson({
			description:
				'Tasks over 50 ms and keydown durations while the intro (seed content, seed 1999) prepares its glyphs, at 1280 × 720, device pixel ratio 1, real clock, CPU slowed 4× with Emulation.setCPUThrottlingRate, a key pressed every 50 ms with Input.dispatchKeyEvent. Creation: the task that creates the engine. Preparation: from the end of that task to IntroEngine.ready; its tasks are split into tasks of the preparation itself and frames (tasks in which an animation-frame callback ran). After ready: the following second, in which the first frames are drawn with the glyphs. Keydown durations come from Event Timing, which reports none under 16 ms. Milliseconds; null where no task or keydown reached the threshold.',
			method: 'packages/intro/e2e/preparation.spec.ts',
			browser: `Chromium ${browser.version()} headless, WebGL on SwiftShader`,
			cpuSlowdown: CPU_SLOWDOWN,
			keyIntervalMs: KEY_INTERVAL_MS,
			renderers,
		}),
	);
});
