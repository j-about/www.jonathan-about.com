/**
 * Host of the intro engine (`@jonathan-about/intro`).
 *
 * The engine is not part of the page's bundle: an injected loader fetches it,
 * once the gate is interactive, when the browser is idle and at low network
 * priority (`prefetch`), or when the intro starts if it has not arrived yet.
 * A failed load is retried on the next start.
 *
 * Creating the engine is one long task (the WebGL context, the first run of
 * the engine and three.js code, the plan). It never runs in the task of the
 * interaction that asked for the intro: the engine starts once the frame that
 * follows the start request has been presented (`scheduleAfterNextFrame`) and
 * the engine has loaded, whichever comes last, so that the browser paints the
 * response to the click or key first.
 *
 * Each start runs one session, which ends exactly once, by calling `onEnd`:
 *
 * - when the engine completes or is skipped;
 * - at once, when no loader is configured or there is no intro content;
 * - when loading fails, or when the engine refuses to start (for example on
 *   content it cannot render);
 * - when the session is skipped before the engine has started; the engine
 *   then never starts.
 *
 * In every case the page is then shown; the intro never blocks it.
 */

import type {
	IntroContent,
	IntroController,
	IntroOptions,
	IntroPhaseId,
	IntroRenderer,
} from '@jonathan-about/intro';
import type { SoundEngine } from '@jonathan-about/sound';

/** What the website uses of the engine module. */
export interface IntroModule {
	startIntro(options: IntroOptions): IntroController;
}

export type IntroLoader = () => Promise<IntroModule>;

/** Runs `callback` when the browser is idle. */
export type IdleScheduler = (callback: () => void) => void;

/** Starts fetching the module scripts at `paths`, at low network priority. */
export type ModulePreloader = (paths: readonly string[]) => void;

/** Runs `callback` in a task after the next frame has been presented; returns a function that cancels it. */
export type FrameScheduler = (callback: () => void) => () => void;

export interface IntroStartOptions {
	/** Empty element covering the viewport, above the page. */
	readonly container: HTMLElement;
	/** Resolved intro content; `null` ends the session at once. */
	readonly content: IntroContent | null;
	readonly reducedMotion: boolean;
	readonly sound: SoundEngine | null;
	readonly showFps: boolean;
	/** Receives each phase the running engine enters, in order. */
	readonly onPhaseChange?: (phase: IntroPhaseId) => void;
	/** Called once when the session ends, whatever the reason. */
	readonly onEnd: (outcome: IntroOutcome) => void;
}

/** How a session ended. */
export type IntroOutcome =
	| 'completed'
	| 'skipped'
	| 'unavailable'
	| 'load-failed'
	| 'start-failed'
	| 'destroyed';

export interface IntroSession {
	/** Ends the intro at once; `onEnd` receives `skipped`. */
	skip(): void;
	/** Stops the intro and releases it without calling `onEnd` (unmounting). */
	destroy(): void;
	/** Renderer of the running engine, `null` while none runs. */
	readonly renderer: IntroRenderer | null;
}

export interface IntroHost {
	/** Whether an engine can be loaded at all. */
	readonly available: boolean;
	/**
	 * Starts loading the engine when the browser is idle; does nothing when it
	 * is loaded or loading. `modules`, the paths of the engine's module
	 * scripts, are preloaded at low priority first, so that the load fetches
	 * them at that priority.
	 */
	prefetch(modules?: readonly string[]): void;
	start(options: IntroStartOptions): IntroSession;
}

/** `requestIdleCallback` where the browser has it, a zero-delay timeout otherwise. */
export const scheduleWhenIdle: IdleScheduler = (callback) => {
	if (typeof window.requestIdleCallback === 'function') {
		window.requestIdleCallback(() => callback(), { timeout: 2_000 });
	} else {
		window.setTimeout(callback, 0);
	}
};

/**
 * Nonce of the document's Content-Security-Policy, from the
 * `<meta property="csp-nonce">` the server renders; empty without one.
 * Browsers hide the nonce attribute once the document is parsed; the
 * element's `nonce` property keeps the value.
 */
function documentNonce(doc: Document): string {
	const meta = doc.querySelector<HTMLMetaElement>('meta[property="csp-nonce"]');
	if (meta === null) {
		return '';
	}
	return meta.nonce || meta.getAttribute('nonce') || '';
}

/**
 * A `ModulePreloader` of `doc`: adds to `<head>` a
 * `<link rel="modulepreload" fetchpriority="low">` for each path no `<link>`
 * of the document references yet, with the nonce of the document's
 * Content-Security-Policy when it has one. The import of the engine goes
 * through Vite's preload helper, which adds a module preload for each chunk
 * the engine needs unless a `<link>` already references it, and then imports
 * the engine: with these links in place, its chunks are fetched once, at low
 * priority.
 */
export function lowPriorityModulePreloader(doc: Document): ModulePreloader {
	return (paths) => {
		const linked = new Set(Array.from(doc.getElementsByTagName('link'), (link) => link.href));
		const nonce = documentNonce(doc);
		for (const path of paths) {
			const href = new URL(path, doc.baseURI).href;
			if (linked.has(href)) {
				continue;
			}
			linked.add(href);
			const link = doc.createElement('link');
			link.rel = 'modulepreload';
			link.setAttribute('fetchpriority', 'low');
			link.crossOrigin = '';
			if (nonce !== '') {
				link.setAttribute('nonce', nonce);
			}
			link.href = href;
			doc.head.append(link);
		}
	};
}

/** `lowPriorityModulePreloader` of the page's document. */
export const preloadModulesAtLowPriority: ModulePreloader = (paths) =>
	lowPriorityModulePreloader(document)(paths);

/** What `afterNextFrame` needs from the window. */
export interface FrameHost {
	requestAnimationFrame(callback: FrameRequestCallback): number;
	cancelAnimationFrame(handle: number): void;
	readonly scheduler?: Pick<Scheduler, 'postTask'>;
	readonly MessageChannel: typeof MessageChannel;
}

/** Priority of the task that follows the frame: that of ordinary tasks. */
const AFTER_FRAME_TASK: SchedulerPostTaskOptions = { priority: 'user-visible' };

/**
 * Posts `callback` as a task of `host`: with `scheduler.postTask` at the
 * `user-visible` priority where the browser has it, otherwise as a message
 * on a new `MessageChannel`, which is queued at once, without the minimum
 * delay of nested timeouts. The channel is closed when its message arrives.
 */
function postTask(host: FrameHost, callback: () => void): void {
	const scheduler = host.scheduler;
	if (scheduler !== undefined && typeof scheduler.postTask === 'function') {
		void scheduler.postTask(callback, AFTER_FRAME_TASK);
		return;
	}
	const channel = new host.MessageChannel();
	channel.port1.onmessage = (): void => {
		channel.port1.close();
		callback();
	};
	channel.port2.postMessage(null);
}

/**
 * A `FrameScheduler` of `host`: an animation frame, then a task posted from
 * the frame callback, which runs once that frame has been rendered and
 * presented, after the input and rendering already due.
 */
export function afterNextFrame(host: FrameHost): FrameScheduler {
	return (callback) => {
		let cancelled = false;
		const frame = host.requestAnimationFrame(() => {
			postTask(host, () => {
				if (!cancelled) {
					callback();
				}
			});
		});
		return () => {
			cancelled = true;
			host.cancelAnimationFrame(frame);
		};
	};
}

/** `afterNextFrame` of the page's window. */
export const scheduleAfterNextFrame: FrameScheduler = (callback) =>
	afterNextFrame(window)(callback);

export function createIntroHost(options: {
	readonly loader: IntroLoader | null;
	readonly scheduleIdle?: IdleScheduler;
	readonly scheduleAfterFrame?: FrameScheduler;
	readonly preloadModules?: ModulePreloader;
}): IntroHost {
	const { loader } = options;
	const scheduleIdle = options.scheduleIdle ?? scheduleWhenIdle;
	const scheduleAfterFrame = options.scheduleAfterFrame ?? scheduleAfterNextFrame;
	const preloadModules = options.preloadModules ?? preloadModulesAtLowPriority;
	let loading: Promise<IntroModule> | null = null;
	let prefetchScheduled = false;

	const load = (): Promise<IntroModule> => {
		if (loader === null) {
			return Promise.reject(new Error('No intro engine is configured'));
		}
		if (loading === null) {
			const attempt = loader();
			loading = attempt;
			attempt.catch(() => {
				if (loading === attempt) {
					loading = null;
				}
			});
		}
		return loading;
	};

	return {
		available: loader !== null,

		prefetch(modules: readonly string[] = []): void {
			if (loader === null || loading !== null || prefetchScheduled) {
				return;
			}
			prefetchScheduled = true;
			scheduleIdle(() => {
				prefetchScheduled = false;
				if (loading !== null) {
					return;
				}
				if (modules.length > 0) {
					preloadModules(modules);
				}
				load().catch(() => {});
			});
		},

		start(start: IntroStartOptions): IntroSession {
			let ended = false;
			let skipped = false;
			let controller: IntroController | null = null;
			let cancelFrame: (() => void) | null = null;

			const end = (outcome: IntroOutcome): void => {
				if (ended) {
					return;
				}
				ended = true;
				cancelFrame?.();
				cancelFrame = null;
				if (outcome !== 'destroyed') {
					start.onEnd(outcome);
				}
			};

			const run = (engine: IntroModule, content: IntroContent): void => {
				if (ended) {
					return;
				}
				try {
					controller = engine.startIntro({
						container: start.container,
						content,
						reducedMotion: start.reducedMotion,
						sound: start.sound,
						showFps: start.showFps,
						...(start.onPhaseChange === undefined ? {} : { onPhaseChange: start.onPhaseChange }),
						onComplete: () => {
							controller = null;
							end(skipped ? 'skipped' : 'completed');
						},
					});
				} catch {
					controller = null;
					end('start-failed');
				}
			};

			if (loader === null || start.content === null) {
				queueMicrotask(() => end('unavailable'));
			} else {
				const content = start.content;
				const framePresented = new Promise<void>((resolve) => {
					cancelFrame = scheduleAfterFrame(resolve);
				});
				Promise.all([load(), framePresented]).then(
					([engine]) => run(engine, content),
					() => end('load-failed'),
				);
			}

			const session: IntroSession = {
				skip(): void {
					skipped = true;
					const running = controller;
					controller = null;
					running?.skip();
					end('skipped');
				},
				destroy(): void {
					const running = controller;
					controller = null;
					end('destroyed');
					running?.destroy();
				},
				get renderer(): IntroRenderer | null {
					return controller?.renderer ?? null;
				},
			};
			return session;
		},
	};
}
