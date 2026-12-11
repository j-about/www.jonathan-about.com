/**
 * Web Audio implementation of the SoundEngine contract.
 *
 * Lifecycle: the engine creates no AudioContext until `unlock()` is called
 * from a user gesture while sound is on (or `setEnabled(true)` after such an
 * unlock). Until then every call is a silent no-op, except that a hum
 * requested with `startHum()` is remembered and starts with the context.
 *
 * The browser decides whether the context may start: a `resume()` it refuses
 * stays pending, and the context does not run (`suspended`, or `interrupted`
 * in WebKit) until a later `resume()`, called by the next `unlock()`, is
 * allowed. Every browser allows a start requested with transient activation
 * (`navigator.userActivation.isActive`: during a click or key press, or in the
 * few seconds after it); WebKit refuses any other first start. One-shot
 * sounds requested while the context starts are held and play once it runs.
 * When a start requested without transient activation is still pending as
 * another `resume()` is called, the browser may have refused it: the sounds
 * held for it are dropped rather than played late, all at once. Where the
 * browser does not expose `navigator.userActivation`, every start counts as
 * requested with transient activation.
 *
 * The context runs only while sound is on and the tab is visible: switching
 * sound off or hiding the tab fades the output to silence, then suspends the
 * context; switching on or showing the tab resumes it and fades back in.
 * Public methods never throw: failures go to the `onError` callback.
 */
import { CRACKLE, HUM, MASTER, TICK } from './design.ts';
import { SoundEngineError } from './errors.ts';
import { createRelayBuffer, createTextureBuffers, type TextureBuffers } from './noise.ts';
import { createRandom, type RandomSource, randomItem } from './random.ts';
import {
	createMasterChain,
	type MasterChain,
	playCrackle,
	playPowerOn,
	playTick,
	type ReleasableVoice,
	startHum,
	type TimedVoice,
} from './synthesis.ts';
import type { SoundEngine } from './types.ts';
import type { AudioBufferLike, AudioContextFactory, AudioContextLike } from './web-audio.ts';

export interface SoundEngineOptions {
	/** Whether sound is switched on, from the visitor's stored preference. */
	readonly enabled: boolean;
	/** Whether the visitor prefers reduced motion: crackle and ticks are then muted. */
	readonly reducedMotion: boolean;
	/** Creates the audio context on unlock; defaults to `createBrowserAudioContext`. */
	readonly audioContextFactory?: AudioContextFactory;
	/** Seed of the random variations of the noise textures and the ticks; random by default. */
	readonly seed?: number;
	/**
	 * The page's user activation, read when the context is resumed; defaults to
	 * `navigator.userActivation`. `null` where the browser does not expose it.
	 */
	readonly userActivation?: UserActivationLike | null;
	/** Receives every failure; defaults to `reportError`, which logs without throwing. */
	readonly onError?: (error: SoundEngineError) => void;
}

/**
 * Voices start this long after the current context time, so that the first
 * milliseconds of their envelopes are never in the past when rendering starts.
 */
const SCHEDULE_AHEAD_S = 0.01;

/** Tolerance of comparisons between context times, which accumulate rounding errors. */
const CLOCK_TOLERANCE_S = 1e-6;

/** What the engine reads of the page's user activation (`UserActivation`). */
export interface UserActivationLike {
	/** Whether the page has transient activation: a click or key press, now or a few seconds ago. */
	readonly isActive: boolean;
}

/** The page's `navigator.userActivation`, or `null` where the browser has none. */
function browserUserActivation(): UserActivationLike | null {
	const host: { readonly navigator?: { readonly userActivation?: UserActivationLike } } =
		globalThis;
	return host.navigator?.userActivation ?? null;
}

/** Creates a browser AudioContext, or throws a SoundEngineError when Web Audio is missing. */
export function createBrowserAudioContext(): AudioContextLike {
	if (typeof globalThis.AudioContext !== 'function') {
		throw new SoundEngineError('unsupported', 'The Web Audio API is not available.');
	}
	return new AudioContext();
}

/** Hands an error to the host's error reporting without interrupting the caller. */
function reportUncaught(error: unknown): void {
	if (typeof globalThis.reportError === 'function') {
		globalThis.reportError(error);
	}
}

/** A one-shot sound, played on a running context. */
type OneShot = (context: AudioContextLike, master: MasterChain) => void;

function toEngineError(cause: unknown): SoundEngineError {
	return cause instanceof SoundEngineError
		? cause
		: new SoundEngineError('playback-failed', 'A sound could not be played.', { cause });
}

class WebAudioSoundEngine implements SoundEngine {
	#enabled: boolean;
	#reducedMotion: boolean;
	#hidden = false;
	#humRequested = false;
	#unlocked = false;
	#unavailable = false;
	#pendingResumes = 0;
	/**
	 * Whether one of the pending `resume()` calls was made with transient
	 * activation, which every browser allows to start the context.
	 */
	#startActivated = false;
	/** One-shot sounds requested while the context starts, played once it runs. */
	#held: OneShot[] = [];
	#context: AudioContextLike | null = null;
	#master: MasterChain | null = null;
	#hum: ReleasableVoice | null = null;
	#crackles: TimedVoice[] = [];
	#textures: TextureBuffers | null = null;
	#relay: AudioBufferLike | null = null;
	#lastTickAt = Number.NEGATIVE_INFINITY;
	#suspendTimer: ReturnType<typeof setTimeout> | null = null;
	readonly #random: RandomSource;
	readonly #createContext: AudioContextFactory;
	readonly #onError: (error: SoundEngineError) => void;
	readonly #userActivation: UserActivationLike | null;

	constructor(options: SoundEngineOptions) {
		this.#enabled = options.enabled;
		this.#reducedMotion = options.reducedMotion;
		this.#createContext = options.audioContextFactory ?? createBrowserAudioContext;
		this.#onError = options.onError ?? reportUncaught;
		this.#userActivation =
			options.userActivation === undefined ? browserUserActivation() : options.userActivation;
		this.#random = createRandom(options.seed ?? Math.floor(Math.random() * 2 ** 32));
	}

	get enabled(): boolean {
		return this.#enabled;
	}

	setEnabled(enabled: boolean): void {
		if (enabled === this.#enabled) {
			return;
		}
		this.#enabled = enabled;
		if (enabled) {
			if (this.#unlocked) {
				void this.#activate();
			}
			return;
		}
		this.#guard(() => {
			this.#silence(true);
		});
	}

	unlock(): Promise<void> {
		this.#unlocked = true;
		if (!this.#enabled) {
			return Promise.resolve();
		}
		return this.#activate();
	}

	powerOn(): void {
		this.#playOneShot((context, master) => {
			this.#relay ??= createRelayBuffer(context, this.#random);
			playPowerOn(context, master.input, context.currentTime + SCHEDULE_AHEAD_S, this.#relay);
		});
	}

	startHum(): void {
		this.#humRequested = true;
		this.#guard(() => {
			this.#startRequestedHum();
		});
	}

	stopHum(): void {
		this.#humRequested = false;
		this.#guard(() => {
			const context = this.#context;
			const hum = this.#hum;
			if (context === null || hum === null) {
				return;
			}
			this.#hum = null;
			hum.release(context.currentTime, HUM.releaseTimeConstantS);
		});
	}

	crackle(durationMs: number): void {
		if (!Number.isFinite(durationMs) || durationMs <= 0) {
			return;
		}
		this.#playOneShot((context, master) => {
			if (this.#reducedMotion) {
				return;
			}
			const now = context.currentTime;
			this.#crackles = this.#crackles.filter((voice) => voice.endTime > now);
			if (this.#crackles.length >= CRACKLE.maxVoices) {
				return;
			}
			const textures = this.#ensureTextures(context);
			this.#crackles.push(
				playCrackle(
					context,
					master.input,
					randomItem(this.#random, textures.crackle),
					now + SCHEDULE_AHEAD_S,
					durationMs / 1000,
					this.#random,
				),
			);
		});
	}

	tick(): void {
		this.#playOneShot((context, master) => {
			if (this.#reducedMotion) {
				return;
			}
			const now = context.currentTime;
			if (now - this.#lastTickAt < TICK.minIntervalS - CLOCK_TOLERANCE_S) {
				return;
			}
			this.#lastTickAt = now;
			const textures = this.#ensureTextures(context);
			playTick(
				context,
				master.tickInput,
				randomItem(this.#random, textures.ticks),
				now + SCHEDULE_AHEAD_S,
				this.#random,
			);
		});
	}

	setSuspended(suspended: boolean): void {
		if (suspended === this.#hidden) {
			return;
		}
		this.#hidden = suspended;
		const context = this.#context;
		if (context === null) {
			return;
		}
		if (suspended) {
			this.#guard(() => {
				this.#silence(false);
			});
			return;
		}
		if (this.#enabled && this.#unlocked) {
			void this.#activate();
		}
	}

	setReducedMotion(reducedMotion: boolean): void {
		this.#reducedMotion = reducedMotion;
		this.#guard(() => {
			const context = this.#context;
			if (reducedMotion && context !== null) {
				this.#releaseCrackles(context.currentTime);
			}
		});
	}

	/** Creates the context if needed, fades the output in, starts a requested hum and resumes. */
	#activate(): Promise<void> {
		const context = this.#ensureContext();
		if (context === null) {
			return Promise.resolve();
		}
		this.#guard(() => {
			this.#cancelSuspend();
			this.#rampOutput(context);
			this.#startRequestedHum();
		});
		return this.#resume(context).then(() => {
			this.#guard(() => {
				if (!this.#reducedMotion) {
					this.#ensureTextures(context);
				}
			});
		});
	}

	#ensureContext(): AudioContextLike | null {
		if (this.#context !== null) {
			return this.#context;
		}
		if (this.#unavailable) {
			return null;
		}
		try {
			const context = this.#createContext();
			this.#context = context;
			this.#master = createMasterChain(context, this.#outputTarget());
			return context;
		} catch (cause) {
			this.#unavailable = true;
			this.#report(
				cause instanceof SoundEngineError
					? cause
					: new SoundEngineError('context-failed', 'The audio context could not be created.', {
							cause,
						}),
			);
			return null;
		}
	}

	/**
	 * Resumes the context unless the tab is hidden; never rejects. A start
	 * still pending when another `resume()` is needed, and requested without
	 * transient activation only, may have been refused by the browser: the
	 * sounds held for it are dropped. A start requested with transient
	 * activation is allowed: its sounds stay held until it runs.
	 */
	#resume(context: AudioContextLike): Promise<void> {
		if (this.#hidden || context.state === 'running' || context.state === 'closed') {
			return Promise.resolve();
		}
		if (this.#pendingResumes > 0 && !this.#startActivated) {
			this.#held = [];
		}
		this.#startActivated ||= this.#userActivation?.isActive ?? true;
		this.#pendingResumes += 1;
		let resumed: Promise<void>;
		try {
			resumed = context.resume();
		} catch (cause) {
			resumed = Promise.reject(cause);
		}
		return resumed
			.then(
				() => {
					if (this.#shouldRun()) {
						this.#playHeld(context);
					} else {
						this.#scheduleSuspend();
					}
				},
				(cause: unknown) => {
					this.#held = [];
					this.#report(
						new SoundEngineError('resume-failed', 'The audio context could not resume.', { cause }),
					);
				},
			)
			.finally(() => {
				this.#pendingResumes -= 1;
				if (this.#pendingResumes === 0) {
					this.#startActivated = false;
				}
			});
	}

	/** Fades the output to silence, releases the voices that must not outlive it and suspends. */
	#silence(releaseHum: boolean): void {
		const context = this.#context;
		if (context === null) {
			return;
		}
		this.#held = [];
		this.#rampOutput(context);
		this.#releaseCrackles(context.currentTime);
		const hum = this.#hum;
		if (releaseHum && hum !== null) {
			this.#hum = null;
			hum.release(context.currentTime, MASTER.muteTimeConstantS);
		}
		this.#scheduleSuspend();
	}

	#scheduleSuspend(): void {
		this.#cancelSuspend();
		this.#suspendTimer = setTimeout(() => {
			this.#suspendTimer = null;
			const context = this.#context;
			if (context === null || this.#shouldRun() || context.state !== 'running') {
				return;
			}
			let suspended: Promise<void>;
			try {
				suspended = context.suspend();
			} catch (cause) {
				suspended = Promise.reject(cause);
			}
			suspended.catch((cause: unknown) => {
				this.#report(
					new SoundEngineError('suspend-failed', 'The audio context could not suspend.', { cause }),
				);
			});
		}, MASTER.suspendDelayMs);
	}

	#cancelSuspend(): void {
		if (this.#suspendTimer !== null) {
			clearTimeout(this.#suspendTimer);
			this.#suspendTimer = null;
		}
	}

	#shouldRun(): boolean {
		return this.#unlocked && this.#enabled && !this.#hidden;
	}

	#outputTarget(): number {
		return this.#enabled && !this.#hidden ? 1 : 0;
	}

	/** Moves the output gain smoothly from its current value to its target. */
	#rampOutput(context: AudioContextLike): void {
		const master = this.#master;
		if (master === null) {
			return;
		}
		const target = this.#outputTarget();
		const gain = master.output.gain;
		const now = context.currentTime;
		gain.cancelScheduledValues(now);
		gain.setValueAtTime(gain.value, now);
		gain.setTargetAtTime(
			target,
			now,
			target === 0 ? MASTER.muteTimeConstantS : MASTER.unmuteTimeConstantS,
		);
	}

	#startRequestedHum(): void {
		const context = this.#context;
		const master = this.#master;
		if (
			!this.#humRequested ||
			!this.#enabled ||
			this.#hum !== null ||
			context === null ||
			master === null
		) {
			return;
		}
		this.#hum = startHum(context, master.input, context.currentTime + SCHEDULE_AHEAD_S);
	}

	#releaseCrackles(at: number): void {
		for (const voice of this.#crackles) {
			voice.release(at, MASTER.muteTimeConstantS);
		}
		this.#crackles = [];
	}

	#ensureTextures(context: AudioContextLike): TextureBuffers {
		this.#textures ??= createTextureBuffers(context, this.#random);
		return this.#textures;
	}

	/**
	 * Plays `play` when sound is on and the tab is visible: at once when the
	 * context runs, once it runs when it is starting (`#held`), and not at all
	 * otherwise.
	 */
	#playOneShot(play: OneShot): void {
		const context = this.#context;
		const master = this.#master;
		if (context === null || master === null || !this.#enabled || this.#hidden) {
			return;
		}
		if (context.state === 'running') {
			this.#guard(() => {
				play(context, master);
			});
		} else if (this.#pendingResumes > 0) {
			this.#held.push(play);
		}
	}

	/** Plays the one-shot sounds held while the context started, once it runs. */
	#playHeld(context: AudioContextLike): void {
		const held = this.#held;
		const master = this.#master;
		this.#held = [];
		if (context.state !== 'running' || master === null) {
			return;
		}
		for (const play of held) {
			this.#guard(() => {
				play(context, master);
			});
		}
	}

	#guard(action: () => void): void {
		try {
			action();
		} catch (cause) {
			this.#report(toEngineError(cause));
		}
	}

	#report(error: SoundEngineError): void {
		try {
			this.#onError(error);
		} catch (handlerError) {
			reportUncaught(handlerError);
		}
	}
}

/**
 * Creates the sound engine. No audio context exists until `unlock()` is called
 * from a user gesture; see docs/sound.md for the integration recipe.
 */
export function createSoundEngine(options: SoundEngineOptions): SoundEngine {
	return new WebAudioSoundEngine(options);
}
