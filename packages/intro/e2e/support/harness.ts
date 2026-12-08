/**
 * Opens the harness with the page clock installed before load, starts the
 * intro on a paused clock and moves it to given intro times.
 */
import type { Page } from '@playwright/test';
import '../../harness/api.ts';

/** Page time at which the intro starts, far enough to be after the page load. */
const START_AT_MS = 120_000;

export interface PausedIntro {
	/** Jumps to `timeMs` (later than the previous time) and draws that frame only. */
	goTo(timeMs: number): Promise<void>;
	/** Lets `durationMs` pass, drawing every animation frame on the way. */
	runFor(durationMs: number): Promise<void>;
	/** Last phase reported through `onPhaseChange`. */
	phase(): Promise<number>;
}

/** Loads the harness with `query`, then starts the intro on a paused page clock at intro time 0. */
export async function startPausedIntro(page: Page, query: string): Promise<PausedIntro> {
	await page.clock.install({ time: 0 });
	await page.goto(`/?autostart=0&${query}`);
	await page.clock.pauseAt(START_AT_MS);
	await page.evaluate(() => window.introHarness.start());
	let current = 0;
	return {
		async goTo(timeMs: number): Promise<void> {
			if (timeMs < current) {
				throw new Error(`Cannot go back from ${current} ms to ${timeMs} ms.`);
			}
			if (timeMs > current) {
				await page.clock.fastForward(timeMs - current);
				current = timeMs;
			}
			await page.evaluate(() => window.introHarness.drawNow());
		},
		async runFor(durationMs: number): Promise<void> {
			await page.clock.runFor(durationMs);
			current += durationMs;
		},
		phase(): Promise<number> {
			return page.evaluate(() => window.introHarness.phases.at(-1)?.phase ?? 0);
		},
	};
}
