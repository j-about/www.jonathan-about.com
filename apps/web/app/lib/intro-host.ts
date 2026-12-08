/**
 * Host of the intro engine (`@jonathan-about/intro`).
 *
 * The engine is not part of the page's bundle: an injected loader fetches it,
 * at idle priority once the gate is interactive (`prefetch`), or when the
 * intro starts if it has not arrived yet. A failed load is retried on the
 * next start. Each start runs one session, which ends exactly once, by
 * calling `onEnd`:
 *
 * - when the engine completes or is skipped;
 * - at once, when no loader is configured or there is no intro content;
 * - when loading fails, or when the engine refuses to start (for example on
 *   content it cannot render);
 * - when the session is skipped before the engine has arrived.
 *
 * In every case the page is then shown; the intro never blocks it.
 */

import type {
	IntroContent,
	IntroController,
	IntroOptions,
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

export interface IntroStartOptions {
	/** Empty element covering the viewport, above the page. */
	readonly container: HTMLElement;
	/** Resolved intro content; `null` ends the session at once. */
	readonly content: IntroContent | null;
	readonly reducedMotion: boolean;
	readonly sound: SoundEngine | null;
	readonly showFps: boolean;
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
	/** Starts loading the engine at idle priority; does nothing when it is loaded or loading. */
	prefetch(): void;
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

export function createIntroHost(options: {
	readonly loader: IntroLoader | null;
	readonly scheduleIdle?: IdleScheduler;
}): IntroHost {
	const { loader } = options;
	const scheduleIdle = options.scheduleIdle ?? scheduleWhenIdle;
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

		prefetch(): void {
			if (loader === null || loading !== null || prefetchScheduled) {
				return;
			}
			prefetchScheduled = true;
			scheduleIdle(() => {
				prefetchScheduled = false;
				load().catch(() => {});
			});
		},

		start(start: IntroStartOptions): IntroSession {
			let ended = false;
			let skipped = false;
			let controller: IntroController | null = null;

			const end = (outcome: IntroOutcome): void => {
				if (ended) {
					return;
				}
				ended = true;
				if (outcome !== 'destroyed') {
					start.onEnd(outcome);
				}
			};

			if (loader === null || start.content === null) {
				queueMicrotask(() => end('unavailable'));
			} else {
				const content = start.content;
				load().then(
					(engine) => {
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
								onComplete: () => {
									controller = null;
									end(skipped ? 'skipped' : 'completed');
								},
							});
						} catch {
							controller = null;
							end('start-failed');
						}
					},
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
