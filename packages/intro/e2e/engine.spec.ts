/**
 * Behaviour of the engine in the browser: sound cues, skip, the pause while
 * the tab is hidden, the fallbacks to Canvas 2D, and the end or the loss of
 * the renderer while the glyphs are being prepared.
 */
import { expect, type Page, test } from '@playwright/test';
import '../harness/api.ts';
import { CUT_CRACKLE_MS } from '../src/sequencer/plan.ts';
import { startPausedIntro } from './support/harness.ts';
import { SEED_TIMELINE } from './support/shots.ts';

/**
 * Longest slice of the WebGL preparation with the CPU slowed four times: the
 * slice budget plus the longest step that a slice finishes, with margin for a
 * busy machine. Built in a single slice, the whole atlas makes one slice of
 * about 300 ms with this slowdown.
 */
const MAX_SLICE_MS = 150;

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

/** What the page saw of the preparation since `probePreparation`. */
interface PreparationProbe {
	/** Calls of `scheduler.postTask`, with which the preparation yields to the event loop. */
	yields: number;
	/** Longest time from the start of the task posted by a yield to the next yield: a slice. */
	longestSliceMs: number;
	/** Textures 2048 texels wide allocated in a WebGL 2 context: the glyph atlas. */
	atlasUploads: number;
}

declare global {
	interface Window {
		preparationProbe: PreparationProbe;
		/** WebGL context of a run, kept by a test after the run has ended. */
		introContext?: WebGL2RenderingContext | null;
	}
}

/** What the probe does at one yield of the preparation. */
interface ProbeAction {
	readonly kind: 'skip' | 'lose-context';
	/** The yield it acts at, counted from 1. */
	readonly atYield: number;
}

/**
 * Counts the yields of the preparation and the uploads of the glyph atlas
 * from now on, measures the slices between yields, and runs `action`, if
 * any, at its yield. After a context loss the preparation resumes once the
 * page has dispatched `webglcontextlost`.
 */
async function probePreparation(page: Page, action: ProbeAction | null): Promise<void> {
	await page.evaluate((action) => {
		const probe: PreparationProbe = { yields: 0, longestSliceMs: 0, atlasUploads: 0 };
		window.preparationProbe = probe;
		const scheduler = window.scheduler;
		const postTask = scheduler.postTask.bind(scheduler);
		let sliceStart: number | null = null;
		Object.defineProperty(scheduler, 'postTask', {
			configurable: true,
			value: <T>(callback: () => T, options?: SchedulerPostTaskOptions): Promise<T> => {
				probe.yields += 1;
				if (sliceStart !== null) {
					probe.longestSliceMs = Math.max(probe.longestSliceMs, performance.now() - sliceStart);
				}
				const task = (): T => {
					sliceStart = performance.now();
					return callback();
				};
				const kind = probe.yields === action?.atYield ? action.kind : null;
				if (kind === 'skip') {
					window.introHarness.skip();
				} else if (kind === 'lose-context') {
					const canvas = document.querySelector<HTMLCanvasElement>('#intro canvas');
					const extension = canvas?.getContext('webgl2')?.getExtension('WEBGL_lose_context');
					if (canvas === null || extension === undefined || extension === null) {
						throw new Error('The intro has no WebGL 2 canvas to lose.');
					}
					const lost = new Promise<void>((resolve) => {
						canvas.addEventListener('webglcontextlost', () => resolve(), { once: true });
					});
					extension.loseContext();
					return lost.then(() => postTask(task, options));
				}
				return postTask(task, options);
			},
		});
		const texStorage2D = WebGL2RenderingContext.prototype.texStorage2D;
		WebGL2RenderingContext.prototype.texStorage2D = function (
			this: WebGL2RenderingContext,
			target: GLenum,
			levels: GLsizei,
			internalformat: GLenum,
			width: GLsizei,
			height: GLsizei,
		): void {
			if (width === 2048) {
				probe.atlasUploads += 1;
			}
			texStorage2D.call(this, target, levels, internalformat, width, height);
		};
	}, action);
}

/**
 * Slows the CPU of the page four times, so that a preparation, which can
 * otherwise end within a few slices, yields many times.
 */
async function slowDownCpu(page: Page): Promise<void> {
	const session = await page.context().newCDPSession(page);
	await session.send('Emulation.setCPUThrottlingRate', { rate: 4 });
}

function preparationProbe(page: Page): Promise<PreparationProbe> {
	return page.evaluate(() => ({ ...window.preparationProbe }));
}

/** Collects the errors the page reports (`reportError` and uncaught errors). */
function pageErrors(page: Page): Error[] {
	const errors: Error[] = [];
	page.on('pageerror', (error) => errors.push(error));
	return errors;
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

test('the end of a WebGL run loses its context, so that later runs never reach the browser limit', async ({
	page,
}) => {
	const intro = await startPausedIntro(page, 'renderer=webgl');
	await intro.goTo(3000);
	const lostBefore = await page.evaluate(() => {
		const canvas = document.querySelector<HTMLCanvasElement>('#intro canvas');
		const context = canvas?.getContext('webgl2') ?? null;
		window.introContext = context;
		return context?.isContextLost() ?? null;
	});
	expect(lostBefore).toBe(false);
	await page.evaluate(() => window.introHarness.skip());
	expect(await page.evaluate(() => window.introContext?.isContextLost() ?? null)).toBe(true);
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

test('prepares the WebGL renderer in slices that yield to the event loop', async ({ page }) => {
	const errors = pageErrors(page);
	await page.goto('/?autostart=0&renderer=webgl');
	await probePreparation(page, null);
	await slowDownCpu(page);
	await page.evaluate(() => window.introHarness.start());
	const probe = await preparationProbe(page);
	expect(probe.yields).toBeGreaterThan(2);
	expect(probe.longestSliceMs).toBeLessThan(MAX_SLICE_MS);
	expect(probe.atlasUploads).toBe(1);
	expect(await page.evaluate(() => window.introHarness.renderer)).toBe('webgl');
	expect(errors).toEqual([]);
});

for (const renderer of ['webgl', 'canvas2d'] as const) {
	for (const atYield of [1, 5]) {
		test(`skip at yield ${atYield} of the ${renderer} preparation stops it and releases the renderer`, async ({
			page,
		}) => {
			const errors = pageErrors(page);
			await page.goto(`/?autostart=0&renderer=${renderer}`);
			await probePreparation(page, { kind: 'skip', atYield });
			await slowDownCpu(page);
			await page.evaluate(() => window.introHarness.start());
			expect(await page.evaluate(() => window.introHarness.completed)).toBe(true);
			expect(await page.locator('#intro').evaluate((element) => element.childElementCount)).toBe(0);
			await page.waitForTimeout(300);
			const probe = await preparationProbe(page);
			expect({ yields: probe.yields, atlasUploads: probe.atlasUploads }).toEqual({
				yields: atYield,
				atlasUploads: 0,
			});
			expect(errors).toEqual([]);
		});
	}
}

test('switches to Canvas 2D when the WebGL context is lost during the preparation', async ({
	page,
}) => {
	const errors = pageErrors(page);
	await page.goto('/?autostart=0&renderer=webgl');
	await probePreparation(page, { kind: 'lose-context', atYield: 1 });
	await page.evaluate(() => window.introHarness.start());
	expect(await page.evaluate(() => window.introHarness.renderer)).toBe('canvas2d');
	expect(await page.locator('#intro canvas').count()).toBe(1);
	expect((await preparationProbe(page)).atlasUploads).toBe(0);
	await expect.poll(() => canvasBrightness(page)).toBeGreaterThan(1);
	expect(await page.evaluate(() => window.introHarness.completed)).toBe(false);
	expect(errors).toEqual([]);
});

test('switches to Canvas 2D when the WebGL preparation fails', async ({ page }) => {
	const errors = pageErrors(page);
	await page.goto('/?autostart=0&renderer=webgl');
	await page.evaluate(() => {
		const getContext = HTMLCanvasElement.prototype.getContext;
		let failed = false;
		Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
			configurable: true,
			value(this: HTMLCanvasElement, type: string, attributes?: { willReadFrequently?: boolean }) {
				if (!failed && type === '2d' && attributes?.willReadFrequently === true) {
					failed = true;
					return null;
				}
				return getContext.call(this, type, attributes);
			},
		});
	});
	await page.evaluate(() => window.introHarness.start());
	expect(await page.evaluate(() => window.introHarness.renderer)).toBe('canvas2d');
	expect(await page.locator('#intro canvas').count()).toBe(1);
	await expect.poll(() => canvasBrightness(page)).toBeGreaterThan(1);
	expect(errors.map((error) => error.message)).toEqual(['Canvas 2D is not available.']);
});
