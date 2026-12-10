/**
 * Reference screenshots at moments derived from the timeline: the whole set
 * with WebGL at 1280 × 720, smaller sets with Canvas 2D, the still version,
 * a phone and the smallest supported screen. The files are committed and
 * reviewed by eye; the tests check the renderer in use and the phase
 * reported at each moment.
 */
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';
import { SEED_FIXTURE_SEED } from '../src/fixtures/seed-content.ts';
import { REDUCED_MOTION_TITLE_MS, reducedMessageTime } from '../src/sequencer/reduced-motion.ts';
import { startPausedIntro } from './support/harness.ts';
import { pickShots, referenceShots, type Shot } from './support/shots.ts';

const SCREENSHOTS = fileURLToPath(new URL('./__screenshots__/', import.meta.url));

async function shoot(
	page: Page,
	set: string,
	renderer: string,
	shots: readonly Shot[],
): Promise<void> {
	const intro = await startPausedIntro(page, `renderer=${renderer}&seed=${SEED_FIXTURE_SEED}`);
	expect(await page.evaluate(() => window.introHarness.renderer)).toBe(renderer);
	for (const shot of shots) {
		await intro.goTo(shot.timeMs);
		expect(await intro.phase(), shot.name).toBe(shot.phase);
		await page.screenshot({ path: `${SCREENSHOTS}${set}/${shot.name}.png`, scale: 'css' });
	}
}

test.describe('reference screenshots', () => {
	test('WebGL at 1280 × 720', async ({ page }) => {
		await shoot(page, 'webgl-1280x720', 'webgl', referenceShots());
	});

	test('Canvas 2D at 1280 × 720', async ({ page }) => {
		const shots = pickShots([
			'p1-mid',
			'p3-letters-in-end+200',
			'p5-message1-typing',
			'p6-first-lock+200',
			'p6-cut4+150',
			'p7-mid',
			'p8-peak',
			'p8-end-100',
			'p10-start+300',
		]);
		await shoot(page, 'canvas2d-1280x720', 'canvas2d', shots);
	});

	test('still version at 1280 × 720', async ({ page }) => {
		const intro = await startPausedIntro(page, 'renderer=reduced-motion');
		const messageCount = 3;
		const moments = [
			{ name: '01-name', timeMs: Math.round(REDUCED_MOTION_TITLE_MS / 2), phase: 3 },
			{
				name: '02-message1',
				timeMs: Math.round(reducedMessageTime(0, messageCount)) + 100,
				phase: 5,
			},
			{ name: '03-all-messages', timeMs: 2900, phase: 5 },
		];
		for (const moment of moments) {
			await intro.goTo(moment.timeMs);
			expect(await intro.phase(), moment.name).toBe(moment.phase);
			await page.screenshot({ path: `${SCREENSHOTS}reduced-motion-1280x720/${moment.name}.png` });
		}
		await intro.goTo(3100);
		expect(await page.evaluate(() => window.introHarness.completed)).toBe(true);
		const calls = await page.evaluate(() => window.introHarness.sound.map((call) => call.name));
		expect(calls).toEqual(['startHum']);
	});
});

test.describe('phone', () => {
	test.use({
		viewport: { width: 390, height: 844 },
		deviceScaleFactor: 3,
		isMobile: true,
		hasTouch: true,
	});

	test('WebGL at 390 × 844', async ({ page }) => {
		const shots = pickShots([
			'p1-mid',
			'p3-letters-in-end+200',
			'p5-message1-typing',
			'p6-cut3+150',
			'p6-last-lock+150',
			'p7-mid',
			'p8-peak',
			'p10-start+300',
		]);
		await shoot(page, 'webgl-390x844', 'webgl', shots);
	});
});

test.describe('smallest supported screen', () => {
	test.use({
		viewport: { width: 320, height: 568 },
		deviceScaleFactor: 2,
		isMobile: true,
		hasTouch: true,
	});

	test('WebGL at 320 × 568', async ({ page }) => {
		await shoot(page, 'webgl-320x568', 'webgl', pickShots(['p3-letters-in-end+200']));
	});
});
