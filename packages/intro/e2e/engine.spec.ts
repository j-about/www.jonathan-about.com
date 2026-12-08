/**
 * Behaviour of the engine in the browser: sound cues, skip, the pause while
 * the tab is hidden, and the fallbacks to Canvas 2D.
 */
import { expect, type Page, test } from '@playwright/test';
import '../harness/api.ts';
import { CUT_CRACKLE_MS } from '../src/sequencer/plan.ts';
import { startPausedIntro } from './support/harness.ts';
import { SEED_TIMELINE } from './support/shots.ts';

function phaseStart(id: number): number {
	return SEED_TIMELINE.phases[id - 1]?.startMs ?? 0;
}

function soundCalls(page: Page): Promise<{ name: string; value: number }[]> {
	return page.evaluate(() =>
		window.introHarness.sound.map((call) => ({ name: call.name, value: call.value })),
	);
}

async function setHidden(page: Page, hidden: boolean): Promise<void> {
	await page.evaluate((value) => {
		Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
		Object.defineProperty(document, 'visibilityState', {
			configurable: true,
			get: () => (value ? 'hidden' : 'visible'),
		});
		document.dispatchEvent(new Event('visibilitychange'));
	}, hidden);
}

/** Mean of the red, green and blue bytes of the intro canvas, read through a 2D copy. */
function canvasBrightness(page: Page): Promise<number> {
	return page.evaluate(() => {
		const source = document.querySelector<HTMLCanvasElement>('#intro canvas');
		if (source === null) {
			return -1;
		}
		const copy = document.createElement('canvas');
		copy.width = 320;
		copy.height = 180;
		const context = copy.getContext('2d');
		if (context === null) {
			return -1;
		}
		context.drawImage(source, 0, 0, copy.width, copy.height);
		const data = context.getImageData(0, 0, copy.width, copy.height).data;
		let sum = 0;
		for (let index = 0; index < data.length; index += 4) {
			sum += (data[index] ?? 0) + (data[index + 1] ?? 0) + (data[index + 2] ?? 0);
		}
		return sum / ((data.length / 4) * 3);
	});
}

test('plays the hum, a tick per typed burst and a crackle on every cut and the dive', async ({
	page,
}) => {
	const intro = await startPausedIntro(page, 'renderer=webgl');
	const message = SEED_TIMELINE.messages[0];
	if (message === undefined) {
		throw new Error('The seed content has no boot message.');
	}
	await intro.goTo(message.startMs - 20);
	await intro.runFor(message.typingEndMs - message.startMs + 40);
	const ticks = (await soundCalls(page)).filter((call) => call.name === 'tick');
	expect(ticks.length).toBeGreaterThan(10);

	const cutCrackles: number[] = [];
	for (const cut of [phaseStart(6), ...SEED_TIMELINE.cues.cutsMs]) {
		await intro.goTo(cut - 20);
		const before = (await soundCalls(page)).length;
		await intro.runFor(60);
		const added = (await soundCalls(page)).slice(before).filter((call) => call.name === 'crackle');
		expect(added, `crackle at ${cut} ms`).toHaveLength(1);
		cutCrackles.push(added[0]?.value ?? 0);
	}
	for (const duration of cutCrackles) {
		expect(duration).toBeGreaterThan(CUT_CRACKLE_MS - 50);
		expect(duration).toBeLessThanOrEqual(CUT_CRACKLE_MS);
	}

	await intro.goTo(phaseStart(7) - 20);
	await intro.runFor(60);
	const dive = (await soundCalls(page)).filter((call) => call.name === 'crackle').at(-1);
	expect(dive?.value ?? 0).toBeGreaterThan(SEED_TIMELINE.cues.tunnelPeakMs - phaseStart(7) - 50);

	const names = (await soundCalls(page)).map((call) => call.name);
	expect(names.filter((name) => name === 'startHum')).toHaveLength(1);
	expect(names).not.toContain('powerOn');
	expect(names).not.toContain('stopHum');
});

test('skip completes at once, empties the container and keeps the hum', async ({ page }) => {
	const intro = await startPausedIntro(page, 'renderer=webgl');
	await intro.goTo(3000);
	await page.evaluate(() => window.introHarness.skip());
	expect(await page.evaluate(() => window.introHarness.completed)).toBe(true);
	expect(await page.locator('#intro').evaluate((element) => element.childElementCount)).toBe(0);
	expect((await soundCalls(page)).map((call) => call.name)).toEqual(['startHum']);
});

test('draws nothing while the tab is hidden and resumes at wall time', async ({ page }) => {
	const intro = await startPausedIntro(page, 'renderer=webgl&perf');
	await intro.goTo(phaseStart(5) - 500);
	await intro.runFor(200);
	const drawn = await page.evaluate(() => window.introHarness.frames().count);
	const callsBefore = (await soundCalls(page)).length;

	await setHidden(page, true);
	await intro.runFor(8000);
	expect(await page.evaluate(() => window.introHarness.frames().count)).toBe(drawn);
	expect((await soundCalls(page)).length).toBe(callsBefore);

	await setHidden(page, false);
	await intro.runFor(50);
	const frames = await page.evaluate(() => window.introHarness.frames());
	expect(frames.times.at(-1) ?? 0).toBeGreaterThanOrEqual(phaseStart(5) - 500 + 200 + 8000);
	const resumed = (await soundCalls(page)).slice(callsBefore);
	expect(resumed.filter((call) => call.name === 'tick').length).toBeLessThanOrEqual(2);
});

test('uses Canvas 2D when WebGL is not available', async ({ page }) => {
	const intro = await startPausedIntro(page, 'renderer=webgl&webgl=0');
	expect(await page.evaluate(() => window.introHarness.renderer)).toBe('canvas2d');
	await intro.goTo(4400);
	expect(await canvasBrightness(page)).toBeGreaterThan(1);
});

test('switches to Canvas 2D when the WebGL context is lost', async ({ page }) => {
	await page.goto('/?autostart=0&renderer=webgl');
	await page.evaluate(() => window.introHarness.start());
	expect(await page.evaluate(() => window.introHarness.renderer)).toBe('webgl');
	await page.evaluate(() => {
		const canvas = document.querySelector<HTMLCanvasElement>('#intro canvas');
		canvas?.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
	});
	await page.waitForFunction(() => window.introHarness.renderer === 'canvas2d');
	await page.waitForTimeout(500);
	expect(await page.locator('#intro canvas').count()).toBe(1);
	expect(await canvasBrightness(page)).toBeGreaterThan(1);
});
