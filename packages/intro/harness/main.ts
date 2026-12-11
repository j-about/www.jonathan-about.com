/**
 * Development harness of the intro (`pnpm --filter @jonathan-about/intro harness`).
 *
 * Query parameters:
 * - `renderer=webgl|canvas2d|reduced-motion`: forces a renderer;
 * - `fps`: shows the frame-rate overlay;
 * - `seed=<integer>`: seed of the random choices (the fixture seed by default);
 * - `autostart=0`: waits for the Connect button or `introHarness.start()`;
 * - `clock=manual`: the intro reads the time set by `introHarness.setTime`, not the page clock;
 * - `capture`: hides the page underneath and keeps the WebGL drawing buffer, for pixel reads;
 * - `webgl=0`: makes every WebGL context request fail, as on a browser without WebGL;
 * - `perf`: records the duration of every frame;
 * - `sound=real`: plays the cues with the Web Audio sound engine (after Connect); the cue log stays empty;
 * - `title=<text>`: the name of phase 3 instead of the fixture's.
 *
 * `window.introHarness` exposes the state and controls the end-to-end tests use.
 */
import '@jonathan-about/fonts/fonts.css';
import { rainFont, terminalFont, traceFont } from '@jonathan-about/fonts';
import { createSoundEngine, type SoundEngine } from '@jonathan-about/sound';
import { createIntroEngine, type IntroEngine } from '../src/engine.ts';
import { SEED_CONTENT, SEED_FIXTURE_SEED } from '../src/fixtures/seed-content.ts';
import type { IntroRenderer } from '../src/types.ts';
import type {
	CaptureResult,
	FrameRecord,
	IntroHarness,
	PhaseChange,
	SoundCall,
	StartTimes,
} from './api.ts';
import { areaGrid, areaMeans, pixelLuminance } from './luminance.ts';

/** Most frames `perf` records, a little more than 60 fps over the longest intro. */
const PERF_CAPACITY = 12_000;

const params = new URLSearchParams(window.location.search);
const container = document.querySelector<HTMLDivElement>('#intro');
const startButton = document.querySelector<HTMLButtonElement>('#start');
const replayButton = document.querySelector<HTMLButtonElement>('#replay');
if (container === null || startButton === null || replayButton === null) {
	throw new Error('The harness page is incomplete.');
}

function parseRenderer(value: string | null): IntroRenderer | undefined {
	return value === 'webgl' || value === 'canvas2d' || value === 'reduced-motion'
		? value
		: undefined;
}

const forcedRenderer = parseRenderer(params.get('renderer'));
const seedParam = params.get('seed');
const seed = seedParam === null ? SEED_FIXTURE_SEED : Number(seedParam);
const manualClock = params.get('clock') === 'manual';
const capture = params.has('capture');
const perf = params.has('perf');
const realSound = params.get('sound') === 'real';
const titleParam = params.get('title');
const content = titleParam === null ? SEED_CONTENT : { ...SEED_CONTENT, title: titleParam };
const reducedMotion =
	forcedRenderer === 'reduced-motion' ||
	(forcedRenderer === undefined && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

const withoutWebgl = params.get('webgl') === '0';
if (capture) {
	document.body.classList.add('capture');
}
if (capture || withoutWebgl) {
	const getContext = HTMLCanvasElement.prototype.getContext;
	Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
		configurable: true,
		value(this: HTMLCanvasElement, type: string, attributes?: Record<string, unknown>) {
			const webgl = type === 'webgl' || type === 'webgl2';
			if (webgl && withoutWebgl) {
				return null;
			}
			return getContext.call(
				this,
				type,
				webgl ? { ...attributes, preserveDrawingBuffer: true } : attributes,
			);
		},
	});
}

let manualTime = 0;
const performanceClock = (): number => performance.now();
const sound: SoundCall[] = [];
const phases: PhaseChange[] = [];

function loggingSound(): SoundEngine {
	const log = (name: string, value = 0): void => {
		sound.push({ name, value, timeMs: performance.now() });
	};
	return {
		enabled: true,
		setEnabled: (enabled) => log('setEnabled', Number(enabled)),
		unlock: async () => log('unlock'),
		powerOn: () => log('powerOn'),
		startHum: () => log('startHum'),
		stopHum: () => log('stopHum'),
		crackle: (durationMs) => log('crackle', durationMs),
		tick: () => log('tick'),
		setSuspended: (suspended) => log('setSuspended', Number(suspended)),
		setReducedMotion: (value) => log('setReducedMotion', Number(value)),
	};
}

const soundEngine: SoundEngine = realSound
	? createSoundEngine({ enabled: true, reducedMotion })
	: loggingSound();

const frameTimes = new Float64Array(PERF_CAPACITY);
const framePhases = new Uint8Array(PERF_CAPACITY);
const frameWork = new Float64Array(PERF_CAPACITY);
const frameIntervals = new Float64Array(PERF_CAPACITY);
let frameCount = 0;
let lastFrameAt = Number.NaN;

let engine: IntroEngine | null = null;

const harness: IntroHarness = {
	started: false,
	ready: false,
	startTimes: null,
	completed: false,
	get renderer(): IntroRenderer | null {
		return engine?.renderer ?? null;
	},
	phases,
	sound,
	async start(): Promise<void> {
		engine?.destroy();
		harness.completed = false;
		harness.ready = false;
		harness.startTimes = null;
		phases.length = 0;
		sound.length = 0;
		frameCount = 0;
		lastFrameAt = Number.NaN;
		if (realSound) {
			await soundEngine.unlock();
			soundEngine.powerOn();
		}
		await Promise.all(
			[terminalFont, rainFont, traceFont].map((font) =>
				document.fonts.load(`400 32px ${font.stack}`),
			),
		);
		const startedAt = performance.now();
		engine = createIntroEngine(
			{
				container,
				content,
				reducedMotion,
				sound: soundEngine,
				seed,
				clock: manualClock ? (): number => manualTime : performanceClock,
				...(forcedRenderer === undefined ? {} : { renderer: forcedRenderer }),
				showFps: params.has('fps'),
				onPhaseChange: (phase) => {
					phases.push({ phase, timeMs: performance.now() - startedAt });
				},
				onComplete: () => {
					harness.completed = true;
					document.body.classList.remove('running');
				},
			},
			perf
				? {
						onFrame: (timeMs, phase, workMs) => {
							if (frameCount >= PERF_CAPACITY) {
								return;
							}
							const now = performance.now();
							frameTimes[frameCount] = timeMs;
							framePhases[frameCount] = phase;
							frameWork[frameCount] = workMs;
							frameIntervals[frameCount] = Number.isNaN(lastFrameAt) ? 0 : now - lastFrameAt;
							lastFrameAt = now;
							frameCount += 1;
						},
					}
				: {},
		);
		const startTimes: StartTimes = { creating: startedAt, created: performance.now(), ready: NaN };
		harness.startTimes = startTimes;
		harness.started = true;
		document.body.classList.add('running');
		await engine.ready;
		if (harness.startTimes === startTimes) {
			harness.startTimes = { ...startTimes, ready: performance.now() };
		}
		harness.ready = true;
	},
	skip(): void {
		engine?.skip();
	},
	drawNow(): void {
		engine?.drawNow();
	},
	setTime(timeMs: number): void {
		manualTime = timeMs;
	},
	captureSeries(fromMs: number, toMs: number, stepMs: number, stride: number): CaptureResult {
		const width = window.innerWidth;
		const height = window.innerHeight;
		const grid = areaGrid(
			width,
			height,
			Math.round((341 * width) / 1024),
			Math.round((256 * height) / 768),
			stride,
		);
		const areaCount = grid.xs.length * grid.ys.length;
		const reader = document.createElement('canvas');
		reader.width = width;
		reader.height = height;
		const context = reader.getContext('2d', { willReadFrequently: true });
		if (context === null) {
			throw new Error('Canvas 2D is not available.');
		}
		const luminance = new Float64Array(width * height);
		const table = new Float64Array((width + 1) * (height + 1));
		const means = new Float64Array(areaCount);
		const result: CaptureResult = { areaCount, times: [], phases: [], means: [] };
		for (let step = 0; ; step += 1) {
			const timeMs = fromMs + step * stepMs;
			if (timeMs > toMs) {
				break;
			}
			manualTime = timeMs;
			engine?.drawNow();
			context.fillStyle = '#000000';
			context.fillRect(0, 0, width, height);
			const canvas = container.querySelector('canvas');
			let opacity = 0;
			if (canvas !== null) {
				opacity = Number(getComputedStyle(canvas).opacity);
				context.drawImage(canvas, 0, 0, width, height);
			}
			pixelLuminance(context.getImageData(0, 0, width, height).data, opacity, luminance);
			areaMeans(luminance, grid, table, means);
			result.times.push(timeMs);
			result.phases.push(phases.at(-1)?.phase ?? 0);
			for (const mean of means) {
				result.means.push(mean);
			}
		}
		return result;
	},
	frames(): FrameRecord {
		return {
			count: frameCount,
			times: Array.from(frameTimes.subarray(0, frameCount)),
			phases: Array.from(framePhases.subarray(0, frameCount)),
			work: Array.from(frameWork.subarray(0, frameCount)),
			intervals: Array.from(frameIntervals.subarray(0, frameCount)),
		};
	},
};

window.introHarness = harness;

startButton.addEventListener('click', () => {
	void harness.start();
});
replayButton.addEventListener('click', () => {
	void harness.start();
});
document.addEventListener('keydown', (event) => {
	if (event.key === 'Escape') {
		harness.skip();
	}
});

if (params.get('autostart') !== '0') {
	void harness.start();
}
