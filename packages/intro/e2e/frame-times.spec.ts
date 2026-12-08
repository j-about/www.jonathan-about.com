/**
 * Frame-time baseline: the whole intro on the real clock, with the CPU
 * slowed four times through the DevTools protocol, at 1280 × 720. Writes the
 * 50th, 95th and 99th percentiles and the maximum of the frame interval and
 * of the time spent drawing each frame, per phase.
 *
 * Headless Chromium draws WebGL with SwiftShader on the CPU, so the numbers
 * describe a slow machine without a GPU; they are a baseline to compare
 * changes against, not a prediction for real devices.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import '../harness/api.ts';
import { SEED_FIXTURE_SEED } from '../src/fixtures/seed-content.ts';
import { SEED_TIMELINE } from './support/shots.ts';

const CPU_SLOWDOWN = 4;
const REPORT = fileURLToPath(
	new URL('../../../docs/measurements/intro-frame-times.json', import.meta.url),
);

interface Stats {
	readonly frames: number;
	readonly p50: number;
	readonly p95: number;
	readonly p99: number;
	readonly max: number;
}

function percentile(sorted: readonly number[], share: number): number {
	if (sorted.length === 0) {
		return 0;
	}
	const index = Math.min(sorted.length - 1, Math.ceil(share * sorted.length) - 1);
	return sorted[Math.max(0, index)] ?? 0;
}

function stats(values: readonly number[]): Stats {
	const sorted = [...values].sort((a, b) => a - b);
	const round = (value: number): number => Number(value.toFixed(2));
	return {
		frames: sorted.length,
		p50: round(percentile(sorted, 0.5)),
		p95: round(percentile(sorted, 0.95)),
		p99: round(percentile(sorted, 0.99)),
		max: round(sorted.at(-1) ?? 0),
	};
}

test('frame times with the CPU slowed four times', async ({ page, browser }) => {
	test.setTimeout(5 * 60_000);
	const session = await page.context().newCDPSession(page);
	await session.send('Emulation.setCPUThrottlingRate', { rate: CPU_SLOWDOWN });
	await page.goto(`/?autostart=0&perf&renderer=webgl&seed=${SEED_FIXTURE_SEED}`);
	await page.evaluate(() => window.introHarness.start());
	await page.waitForFunction(() => window.introHarness.completed, null, {
		timeout: SEED_TIMELINE.totalMs + 60_000,
		polling: 500,
	});
	const record = await page.evaluate(() => window.introHarness.frames());
	await session.send('Emulation.setCPUThrottlingRate', { rate: 1 });
	expect(record.count).toBeGreaterThan(100);

	const phases = SEED_TIMELINE.phases.map((span) => {
		const intervals: number[] = [];
		const work: number[] = [];
		for (let frame = 1; frame < record.count; frame += 1) {
			if (record.phases[frame] === span.id) {
				intervals.push(record.intervals[frame] ?? 0);
				work.push(record.work[frame] ?? 0);
			}
		}
		return {
			phase: span.id,
			durationMs: span.endMs - span.startMs,
			interval: stats(intervals),
			work: stats(work),
		};
	});
	const all = {
		interval: stats(record.intervals.slice(1)),
		work: stats(record.work.slice(1)),
	};
	writeFileSync(
		REPORT,
		`${JSON.stringify(
			{
				description:
					'Frame times of the WebGL intro (seed content, seed 1999) at 1280 × 720, device pixel ratio 1, real clock, CPU slowed 4× with Emulation.setCPUThrottlingRate. interval: time between consecutive frames; work: time spent composing and submitting a frame on the main thread. Milliseconds.',
				method: 'packages/intro/e2e/frame-times.spec.ts',
				browser: `Chromium ${browser.version()} headless, WebGL on SwiftShader`,
				cpuSlowdown: CPU_SLOWDOWN,
				all,
				phases,
			},
			null,
			'\t',
		)}\n`,
	);
});
