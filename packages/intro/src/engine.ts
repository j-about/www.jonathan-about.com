/**
 * Intro engine: runs the plan against the clock and draws one frame per
 * animation frame.
 *
 * Time is wall time from the start: the frame at time `t` is a pure function
 * of the plan and `t`, so a late or dropped frame never shifts the sequence.
 * While the tab is hidden nothing is drawn, but the timeline keeps running;
 * sound cues that fell due meanwhile are dropped rather than played late.
 *
 * The animated version draws with WebGL, or with Canvas 2D when WebGL is not
 * available or its context is lost. The still version for reduced motion is
 * plain DOM text.
 */
import type { IntroPhaseId } from '@jonathan-about/shared/intro';
import { type ResolvedContent, resolveContent } from './content.ts';
import { deviceProfile, readViewport } from './device.ts';
import { IntroContentError } from './errors.ts';
import { computeLayout } from './layout.ts';
import { freshSeed } from './random.ts';
import {
	Canvas2dFrameRenderer,
	Canvas2dUnavailableError,
	type TextSizes,
} from './render/canvas2d/renderer.ts';
import {
	createDisplayList,
	type DisplayList,
	displayListCapacity,
	FrameComposer,
} from './render/display-list.ts';
import { loadIntroFaces } from './render/fonts.ts';
import { FpsOverlay } from './render/fps-overlay.ts';
import type { FrameRenderer } from './render/frame-renderer.ts';
import { ReducedMotionRenderer } from './render/reduced-motion/renderer.ts';
import { WebGlFrameRenderer, WebGlUnavailableError } from './render/webgl/renderer.ts';
import { RAIN_GLYPHS } from './sequencer/glyphs.ts';
import { PHASE_DONE, phaseAt } from './sequencer/phase.ts';
import { CUE_TICK, createIntroPlan, type IntroPlan } from './sequencer/plan.ts';
import {
	createReducedMotionState,
	REDUCED_MOTION_TITLE_MS,
	writeReducedMotionState,
} from './sequencer/reduced-motion.ts';
import { DEFAULT_RING, type RingGeometry } from './sequencer/trace.ts';
import type { IntroController, IntroOptions, IntroRenderer } from './types.ts';

/** A tick due longer ago than this is dropped. */
const LATE_TICK_MS = 120;
/** A crackle is shortened by its delay, and dropped when less than this remains. */
const MIN_CRACKLE_MS = 80;
/** Steps of the layer opacity, whose CSS strings are built once. */
const OPACITY_STEPS = 255;
const OPACITY_STRINGS: readonly string[] = Array.from({ length: OPACITY_STEPS + 1 }, (_, step) =>
	(step / OPACITY_STEPS).toFixed(4),
);

/** Instrumentation used by the development harness. */
export interface IntroEngineHooks {
	/** Called after every drawn frame with the intro time, the phase and the time spent drawing it. */
	readonly onFrame?: (timeMs: number, phase: number, workMs: number) => void;
}

/** Controller with the extra controls of the development harness. */
export interface IntroEngine extends IntroController {
	/** Draws the frame of the current clock time at once, outside the animation-frame loop. */
	drawNow(): void;
	/**
	 * Resolves once the faces are loaded and the glyphs rasterised and
	 * uploaded, or once the intro has ended (at once for the still version).
	 */
	readonly ready: Promise<void>;
}

function validSeed(seed: number | undefined): number {
	if (seed === undefined) {
		return freshSeed();
	}
	if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
		throw new IntroContentError(
			'invalid-seed',
			`The seed must be an integer from 0 to 2^32 − 1, got ${seed}.`,
		);
	}
	return seed;
}

/**
 * Lifecycle shared by both versions: the animation-frame loop, the pause
 * while the tab is hidden, and the single end that releases everything.
 */
abstract class IntroRun implements IntroEngine {
	protected readonly options: IntroOptions;
	protected readonly doc: Document;
	protected readonly win: Window;
	protected readonly resolved: ResolvedContent;
	protected readonly hooks: IntroEngineHooks;
	readonly #clock: () => number;
	readonly #startMs: number;
	#frameRequest = 0;
	#finished = false;
	#reportedPhase = 0;
	abstract readonly ready: Promise<void>;
	abstract readonly renderer: IntroRenderer;

	constructor(options: IntroOptions, resolved: ResolvedContent, hooks: IntroEngineHooks) {
		const doc = options.container.ownerDocument;
		const win = doc.defaultView;
		if (win === null) {
			throw new Error('The intro container is not in a window.');
		}
		this.options = options;
		this.doc = doc;
		this.win = win;
		this.resolved = resolved;
		this.hooks = hooks;
		const performance = win.performance;
		this.#clock = options.clock ?? ((): number => performance.now());
		this.#startMs = this.#clock();
	}

	protected get finished(): boolean {
		return this.#finished;
	}

	/** Starts the loop; called by the subclasses once their state exists. */
	protected begin(): void {
		this.options.sound?.startHum();
		this.doc.addEventListener('visibilitychange', this.#onVisibilityChange);
		this.#request();
	}

	/** Draws the frame at `timeMs`; returns false once the sequence has ended. */
	protected abstract drawAt(timeMs: number): boolean;
	/** Releases the resources of the version. */
	protected abstract release(): void;
	/** Called when the tab becomes visible again. */
	protected resumed(): void {}

	protected reportPhase(phase: IntroPhaseId): void {
		if (phase !== this.#reportedPhase) {
			this.#reportedPhase = phase;
			this.options.onPhaseChange?.(phase);
		}
	}

	drawNow(): void {
		if (this.#finished) {
			return;
		}
		if (!this.drawAt(this.#clock() - this.#startMs)) {
			this.finish(true);
		}
	}

	skip(): void {
		this.finish(true);
	}

	destroy(): void {
		this.finish(false);
	}

	protected finish(complete: boolean): void {
		if (this.#finished) {
			return;
		}
		this.#finished = true;
		this.#cancel();
		this.doc.removeEventListener('visibilitychange', this.#onVisibilityChange);
		this.release();
		this.options.container.replaceChildren();
		if (complete) {
			this.options.onComplete();
		}
	}

	readonly #frame = (): void => {
		this.#frameRequest = 0;
		this.drawNow();
		if (!this.#finished && !this.doc.hidden) {
			this.#request();
		}
	};

	#request(): void {
		if (this.#frameRequest === 0 && !this.#finished) {
			this.#frameRequest = this.win.requestAnimationFrame(this.#frame);
		}
	}

	#cancel(): void {
		if (this.#frameRequest !== 0) {
			this.win.cancelAnimationFrame(this.#frameRequest);
			this.#frameRequest = 0;
		}
	}

	readonly #onVisibilityChange = (): void => {
		if (this.doc.hidden) {
			this.#cancel();
			return;
		}
		this.resumed();
		this.#request();
	};
}

/** The 3-second still version for visitors who prefer reduced motion. */
class StillIntro extends IntroRun {
	readonly renderer = 'reduced-motion';
	readonly ready = Promise.resolve();
	readonly #view: ReducedMotionRenderer;
	readonly #state = createReducedMotionState();
	readonly #messageCount: number;

	constructor(options: IntroOptions, resolved: ResolvedContent, hooks: IntroEngineHooks) {
		super(options, resolved, hooks);
		this.#messageCount = resolved.content.timing.bootMessages.length;
		this.#view = new ReducedMotionRenderer(this.doc, resolved);
		options.container.append(this.#view.root);
		this.begin();
	}

	protected drawAt(timeMs: number): boolean {
		writeReducedMotionState(this.#messageCount, timeMs, this.#state);
		if (this.#state.done) {
			return false;
		}
		this.reportPhase(timeMs < REDUCED_MOTION_TITLE_MS || this.#messageCount === 0 ? 3 : 5);
		this.#view.render(this.#state);
		this.hooks.onFrame?.(timeMs, this.#state.showTitle ? 3 : 5, 0);
		return true;
	}

	protected release(): void {
		this.#view.dispose();
	}
}

/** The animated sequence. */
class AnimatedIntro extends IntroRun {
	readonly ready: Promise<void>;
	readonly #markReady: () => void;
	readonly #seed: number;
	#renderer: FrameRenderer | null = null;
	#plan: IntroPlan | null = null;
	#composer: FrameComposer | null = null;
	#list: DisplayList = createDisplayList(1);
	#ring: RingGeometry = DEFAULT_RING;
	#needsLayout = true;
	#facesReady = false;
	#cueIndex = 0;
	#opacityStep = OPACITY_STEPS;
	readonly #fps: FpsOverlay | null;
	readonly #resizeObserver: ResizeObserver | null;

	constructor(
		options: IntroOptions,
		resolved: ResolvedContent,
		hooks: IntroEngineHooks,
		seed: number,
	) {
		super(options, resolved, hooks);
		let markReady = (): void => {};
		this.ready = new Promise<void>((resolve) => {
			markReady = resolve;
		});
		this.#markReady = markReady;
		this.#seed = seed;
		const preferred = options.renderer === 'canvas2d' ? 'canvas2d' : 'webgl';
		this.#renderer = this.#createRenderer(preferred);
		this.#fps = options.showFps === true ? new FpsOverlay(this.doc, this.renderer) : null;
		if (this.#fps !== null) {
			options.container.append(this.#fps.element);
		}
		this.#resizeObserver =
			typeof ResizeObserver === 'function' ? new ResizeObserver(this.#onResize) : null;
		this.#resizeObserver?.observe(options.container);
		this.win.addEventListener('resize', this.#onResize);
		this.#loadFaces().catch(this.#fail);
		this.begin();
		if (this.#renderer === null) {
			queueMicrotask(() => this.finish(true));
		}
	}

	get renderer(): IntroRenderer {
		return this.#renderer?.kind ?? 'canvas2d';
	}

	async #loadFaces(): Promise<void> {
		await loadIntroFaces(this.doc, {
			terminal: this.resolved.terminalCharacters.join(''),
			rain: RAIN_GLYPHS.join(''),
			trace: this.resolved.traceCharacters.join(''),
		});
		if (this.finished) {
			return;
		}
		this.#facesReady = true;
		await this.#prepare();
	}

	/**
	 * Rasterises the glyphs of the current renderer in time slices, while
	 * the frames stay black. Once done, the measured ring takes effect at the
	 * next frame and `ready` resolves. A preparation cancelled by the end of
	 * the run or by a change of renderer is dropped; a WebGL failure falls
	 * back to Canvas 2D, a Canvas 2D failure ends the intro.
	 */
	async #prepare(): Promise<void> {
		const renderer = this.#renderer;
		if (renderer === null || !this.#facesReady) {
			return;
		}
		let ring: RingGeometry | null;
		try {
			ring = await renderer.prepare(this.doc, this.resolved);
		} catch (error) {
			if (this.finished || this.#renderer !== renderer) {
				return;
			}
			this.win.reportError(error);
			if (renderer.kind === 'webgl') {
				await this.#fallBackToCanvas2d();
				return;
			}
			this.finish(true);
			return;
		}
		if (this.finished || this.#renderer !== renderer) {
			return;
		}
		if (ring !== null) {
			this.#ring = ring;
			this.#needsLayout = true;
		}
		this.#markReady();
	}

	#textSizes(plan: IntroPlan): TextSizes {
		return {
			rainEm: plan.layout.rain.glyphEm,
			titleEm: plan.layout.title.em,
			messageEm: plan.layout.terminal.fontSize,
		};
	}

	#createCanvas(): HTMLCanvasElement {
		const canvas = this.doc.createElement('canvas');
		canvas.setAttribute('aria-hidden', 'true');
		Object.assign(canvas.style, {
			position: 'absolute',
			inset: '0',
			width: '100%',
			height: '100%',
			display: 'block',
		});
		return canvas;
	}

	#createRenderer(preferred: 'webgl' | 'canvas2d'): FrameRenderer | null {
		const plan = this.#layoutPlan();
		if (preferred === 'webgl') {
			const canvas = this.#createCanvas();
			try {
				const renderer = new WebGlFrameRenderer(canvas, displayListCapacity(plan));
				canvas.addEventListener('webglcontextlost', this.#onContextLost);
				this.options.container.prepend(canvas);
				return renderer;
			} catch (error) {
				if (!(error instanceof WebGlUnavailableError)) {
					throw error;
				}
			}
		}
		const canvas = this.#createCanvas();
		try {
			const renderer = new Canvas2dFrameRenderer(canvas, this.resolved, this.#textSizes(plan));
			this.options.container.prepend(canvas);
			return renderer;
		} catch (error) {
			if (error instanceof Canvas2dUnavailableError) {
				return null;
			}
			throw error;
		}
	}

	/** Replaces the WebGL renderer, cancelling its preparation, and prepares Canvas 2D. */
	async #fallBackToCanvas2d(): Promise<void> {
		const previous = this.#renderer;
		if (previous !== null) {
			previous.canvas.removeEventListener('webglcontextlost', this.#onContextLost);
			previous.dispose();
			previous.canvas.remove();
		}
		this.#renderer = this.#createRenderer('canvas2d');
		this.#fps?.setRenderer(this.renderer);
		if (this.#renderer === null) {
			this.finish(true);
			return;
		}
		this.#needsLayout = true;
		this.#applyLayout();
		await this.#prepare();
	}

	readonly #onContextLost = (): void => {
		if (!this.finished) {
			this.#fallBackToCanvas2d().catch(this.#fail);
		}
	};

	/** Ends the intro after an unexpected error, so that the page is shown. */
	readonly #fail = (error: unknown): void => {
		this.win.reportError(error);
		this.finish(true);
	};

	readonly #onResize = (): void => {
		this.#needsLayout = true;
	};

	#size(): { width: number; height: number } {
		const container = this.options.container;
		return {
			width: Math.max(1, container.clientWidth || this.win.innerWidth),
			height: Math.max(1, container.clientHeight || this.win.innerHeight),
		};
	}

	#layoutPlan(): IntroPlan {
		const { width, height } = this.#size();
		const viewport = readViewport(this.win, width, height);
		const profile = deviceProfile(viewport);
		const layout = computeLayout(viewport, profile, this.resolved);
		return createIntroPlan(this.resolved, layout, this.#seed, this.#ring);
	}

	/** Rebuilds the plan for the current size and ring, and resizes the renderer. */
	#applyLayout(): void {
		const renderer = this.#renderer;
		if (renderer === null) {
			return;
		}
		this.#needsLayout = false;
		const plan = this.#layoutPlan();
		this.#plan = plan;
		this.#composer = new FrameComposer(plan, { dive: renderer.kind === 'webgl' });
		const capacity = displayListCapacity(plan);
		if (this.#list.capacity < capacity) {
			this.#list = createDisplayList(capacity);
		}
		if (renderer instanceof Canvas2dFrameRenderer) {
			renderer.setTextSizes(this.#textSizes(plan));
		}
		renderer.resize(
			plan.layout.width,
			plan.layout.height,
			plan.layout.profile.pixelRatio,
			capacity,
		);
	}

	/** Plays the cues that fell due since the last frame, dropping the ones that are too late. */
	#playCues(plan: IntroPlan, timeMs: number): void {
		const { cues } = plan;
		const sound = this.options.sound;
		while (this.#cueIndex < cues.count) {
			const due = cues.times[this.#cueIndex] ?? Number.POSITIVE_INFINITY;
			if (due > timeMs) {
				return;
			}
			const late = timeMs - due;
			if (sound !== null) {
				if (cues.kinds[this.#cueIndex] === CUE_TICK) {
					if (late <= LATE_TICK_MS) {
						sound.tick();
					}
				} else {
					const remaining = (cues.durations[this.#cueIndex] ?? 0) - late;
					if (remaining >= MIN_CRACKLE_MS) {
						sound.crackle(remaining);
					}
				}
			}
			this.#cueIndex += 1;
		}
	}

	#setOpacity(canvas: HTMLCanvasElement, opacity: number): void {
		const step = Math.round(Math.min(1, Math.max(0, opacity)) * OPACITY_STEPS);
		if (step !== this.#opacityStep) {
			this.#opacityStep = step;
			canvas.style.opacity = OPACITY_STRINGS[step] ?? '1';
		}
	}

	protected drawAt(timeMs: number): boolean {
		if (this.#needsLayout) {
			this.#applyLayout();
		}
		const renderer = this.#renderer;
		const plan = this.#plan;
		const composer = this.#composer;
		if (renderer === null || plan === null || composer === null) {
			return false;
		}
		const phase = phaseAt(plan.resolved.timeline, timeMs);
		if (phase === PHASE_DONE) {
			return false;
		}
		this.#playCues(plan, timeMs);
		this.reportPhase(phase);
		const performance = this.win.performance;
		const workStart = performance.now();
		composer.compose(timeMs, this.#list);
		this.#setOpacity(renderer.canvas, this.#list.layerOpacity);
		renderer.render(this.#list);
		const now = performance.now();
		this.#fps?.frame(now);
		this.hooks.onFrame?.(timeMs, phase, now - workStart);
		return true;
	}

	protected override resumed(): void {
		this.#fps?.reset();
	}

	protected release(): void {
		this.#resizeObserver?.disconnect();
		this.win.removeEventListener('resize', this.#onResize);
		const renderer = this.#renderer;
		if (renderer !== null) {
			renderer.canvas.removeEventListener('webglcontextlost', this.#onContextLost);
			renderer.dispose();
		}
		this.#renderer = null;
		this.#plan = null;
		this.#composer = null;
		this.#fps?.dispose();
		this.#markReady();
	}
}

/**
 * Starts the intro with instrumentation for the development harness.
 *
 * @throws {IntroContentError} when the content or the seed cannot produce a coherent sequence.
 */
export function createIntroEngine(
	options: IntroOptions,
	hooks: IntroEngineHooks = {},
): IntroEngine {
	const resolved = resolveContent(options.content);
	const seed = validSeed(options.seed);
	if (options.reducedMotion || options.renderer === 'reduced-motion') {
		return new StillIntro(options, resolved, hooks);
	}
	return new AnimatedIntro(options, resolved, hooks, seed);
}

/**
 * Starts the intro in `options.container`: the animated sequence, or the
 * still version when the visitor prefers reduced motion. Calls
 * `options.onComplete` once after the last frame or on `skip()`.
 *
 * @throws {IntroContentError} when the content or the seed cannot produce a coherent sequence.
 */
export function startIntro(options: IntroOptions): IntroController {
	return createIntroEngine(options);
}
