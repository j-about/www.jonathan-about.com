/**
 * Frame-capture flash test (WCAG 2.3.1) at 1024 × 768.
 *
 * The intro runs on the harness's manual clock, stepped by exactly
 * 1000/60 ms (the page clock only counts whole milliseconds). Every frame is
 * drawn, read back and reduced to the mean relative luminance of 341 × 256
 * areas placed every 64 px; each area's series is then checked for at most
 * three flashes in any one-second window.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { IntroPhaseId } from '@jonathan-about/shared/intro';
import { expect, type Page, test } from '@playwright/test';
import type { CaptureResult } from '../harness/api.ts';
import '../harness/api.ts';
import { SEED_FIXTURE_SEED } from '../src/fixtures/seed-content.ts';
import { MAX_FLASHES_PER_SECOND } from '../src/sequencer/flash.ts';
import { type AreaReport, analyseCapture } from './support/flash-analysis.ts';
import { SEED_TIMELINE } from './support/shots.ts';

const FRAME_MS = 1000 / 60;
const AREA_STRIDE = 64;
/** Frames drawn per round trip to the page. */
const CHUNK_FRAMES = 120;
const REPORT = fileURLToPath(
	new URL('../../../docs/measurements/intro-flash.json', import.meta.url),
);

test.use({ viewport: { width: 1024, height: 768 }, deviceScaleFactor: 1 });

interface Series {
	readonly areaCount: number;
	readonly times: number[];
	readonly phases: number[];
	readonly means: number[];
}

async function capture(page: Page, fromMs: number, toMs: number): Promise<Series> {
	const series: Series = { areaCount: 0, times: [], phases: [], means: [] };
	let areaCount = 0;
	for (let frame = Math.ceil(fromMs / FRAME_MS); frame * FRAME_MS <= toMs; frame += CHUNK_FRAMES) {
		const start = frame * FRAME_MS;
		const end = Math.min(toMs, (frame + CHUNK_FRAMES - 1) * FRAME_MS);
		const chunk: CaptureResult = await page.evaluate(
			([chunkStart, chunkEnd, step, stride]) =>
				window.introHarness.captureSeries(chunkStart, chunkEnd, step, stride),
			[start, end + 0.001, FRAME_MS, AREA_STRIDE] as const,
		);
		areaCount = chunk.areaCount;
		series.times.push(...chunk.times);
		series.phases.push(...chunk.phases);
		series.means.push(...chunk.means);
	}
	return { ...series, areaCount };
}

function phaseOf(timeMs: number): IntroPhaseId | 0 {
	const span = SEED_TIMELINE.phases.find(
		(phase) => timeMs >= phase.startMs && timeMs < phase.endMs,
	);
	return span?.id ?? 0;
}

function summarise(series: Series, reports: readonly AreaReport[]) {
	const worst = reports.reduce((a, b) => (b.transitions > a.transitions ? b : a));
	const largestStep = reports.reduce((a, b) => (b.largestFrameStep > a.largestFrameStep ? b : a));
	const byPhase = SEED_TIMELINE.phases.map((span) => {
		let step = 0;
		for (let frame = 1; frame < series.times.length; frame += 1) {
			const time = series.times[frame] ?? 0;
			if (time < span.startMs || time >= span.endMs) {
				continue;
			}
			for (let area = 0; area < series.areaCount; area += 1) {
				const now = series.means[frame * series.areaCount + area] ?? 0;
				const before = series.means[(frame - 1) * series.areaCount + area] ?? 0;
				step = Math.max(step, Math.abs(now - before));
			}
		}
		return { phase: span.id, largestFrameStep: Number(step.toFixed(4)) };
	});
	return {
		frames: series.times.length,
		areas: series.areaCount,
		maxFlashesPerSecond: worst.flashes,
		maxTransitionsPerSecond: worst.transitions,
		worstWindowStartMs: Number.isNaN(worst.atMs) ? null : Math.round(worst.atMs),
		worstWindowPhase: Number.isNaN(worst.atMs) ? null : phaseOf(worst.atMs),
		largestFrameStep: Number(largestStep.largestFrameStep.toFixed(4)),
		byPhase,
	};
}

test('no area flashes more than three times a second', async ({ page }) => {
	await page.goto(`/?autostart=0&clock=manual&capture&renderer=webgl&seed=${SEED_FIXTURE_SEED}`);
	await page.evaluate(() => window.introHarness.start());
	expect(await page.evaluate(() => window.introHarness.renderer)).toBe('webgl');

	const series = await capture(page, 0, SEED_TIMELINE.totalMs - 1);
	const { cues } = SEED_TIMELINE;
	const covered = (time: number): boolean =>
		series.times.some((captured) => Math.abs(captured - time) <= FRAME_MS);
	for (const cue of [
		...cues.cutsMs,
		cues.tunnelPeakMs,
		cues.lettersInStartMs,
		cues.lettersOutStartMs,
	]) {
		expect(covered(cue), `frame at ${cue} ms`).toBe(true);
	}
	for (const id of [3, 6, 7, 8, 9, 10] as const) {
		const span = SEED_TIMELINE.phases[id - 1];
		expect(span !== undefined && covered(span.startMs) && covered(span.endMs - FRAME_MS)).toBe(
			true,
		);
	}

	const reports = analyseCapture(series.times, series.means, series.areaCount);
	const summary = summarise(series, reports);
	writeFileSync(
		REPORT,
		`${JSON.stringify(
			{
				description:
					'Flash analysis of the WebGL intro (seed content, seed 1999) at 1024 × 768: mean relative luminance of 341 × 256 areas every 64 px, one frame every 1000/60 ms over the whole sequence.',
				method: 'packages/intro/e2e/flash.spec.ts',
				...summary,
			},
			null,
			'\t',
		)}\n`,
	);
	for (const report of reports) {
		expect(report.flashes, `area ${report.area} at ${report.atMs} ms`).toBeLessThanOrEqual(
			MAX_FLASHES_PER_SECOND,
		);
	}
});
