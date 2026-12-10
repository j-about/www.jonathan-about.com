import type { IntroController, IntroOptions } from '@jonathan-about/intro';
import type { IntroSettings } from '@jonathan-about/shared/content';
import { describe, expect, it, vi } from 'vitest';
import { introSeen, takeQueuedGateActions } from '../app/lib/gate.ts';
import {
	afterNextFrame,
	createIntroHost,
	type FrameHost,
	type FrameScheduler,
	type IdleHost,
	type IntroModule,
	type IntroOutcome,
	type IntroStartOptions,
	idleAfterLoad,
} from '../app/lib/intro-host.ts';
import { callingCodeLength, countDigits, formatPhoneForDisplay } from '../app/lib/phone.ts';
import { dataKey } from '../app/lib/route-data.ts';
import { showsGate } from '../app/server/gate.server.ts';
import { toIntroContent } from '../app/server/intro.server.ts';
import { LAYOUT, type RecordedLog, recordingLogger } from './fixtures.ts';

const SETTINGS: IntroSettings = {
	id: 1,
	title_text: null,
	traced_number: null,
	dive_digit_index: null,
	phase1_duration_ms: 2000,
	phase2_duration_ms: 4800,
	phase3_duration_ms: 3800,
	phase3_trail_fade_end_ms: 1200,
	phase3_letters_in_start_ms: 400,
	phase3_letters_in_end_ms: 1600,
	phase3_letters_out_start_ms: 2800,
	phase4_duration_ms: 7050,
	cursor_blink_half_period_ms: 333,
	boot_messages: [
		{ text: 'First boot message', char_interval_ms: 20, hold_ms: 2400 },
		{ text: 'Second boot message', char_interval_ms: 20, hold_ms: 1500 },
	],
	phase6_duration_ms: 24400,
	phase6_cuts: [{ offset_ms: 5400 }, { offset_ms: 7900 }],
	phase6_first_lock_ms: 6900,
	phase6_last_lock_ms: 22400,
	phase7_duration_ms: 800,
	phase8_duration_ms: 6700,
	phase8_peak_ms: 2700,
	phase9_duration_ms: 1800,
	phase10_duration_ms: 1200,
	phase10_terminal_fade_start_ms: 500,
};

describe('phone numbers', () => {
	it('formats E.164 numbers in pairs after the calling code', () => {
		expect(formatPhoneForDisplay('+33183644580')).toBe('+33 1 83 64 45 80');
		expect(formatPhoneForDisplay('+33612345678')).toBe('+33 6 12 34 56 78');
		expect(formatPhoneForDisplay('+14155550123')).toBe('+1 41 55 55 01 23');
		expect(formatPhoneForDisplay('+351912345678')).toBe('+351 9 12 34 56 78');
	});

	it('rejects anything else', () => {
		expect(formatPhoneForDisplay('0183644580')).toBeNull();
		expect(formatPhoneForDisplay('+33 1 83')).toBeNull();
		expect(formatPhoneForDisplay('')).toBeNull();
	});

	it('knows the length of calling codes and counts digits', () => {
		expect(callingCodeLength('33183644580')).toBe(2);
		expect(callingCodeLength('14155550123')).toBe(1);
		expect(callingCodeLength('351912345678')).toBe(3);
		expect(countDigits('+33 1 83 64 45 80')).toBe(11);
	});
});

describe('toIntroContent', () => {
	it('derives the title, the traced number and the dive digit from the profile', () => {
		const content = toIntroContent(
			SETTINGS,
			{ ...LAYOUT.profile, fullName: 'Jane Doe', phone: '+33183644580' },
			recordingLogger(),
		);
		expect(content).toMatchObject({
			title: 'JANE DOE',
			tracedNumber: '+33 1 83 64 45 80',
			diveDigitIndex: 10,
		});
		expect(content?.timing.bootMessages).toHaveLength(2);
	});

	it('uses the stored texts and index when they are set', () => {
		const content = toIntroContent(
			{ ...SETTINGS, title_text: '  NEO  ', traced_number: '555 0199', dive_digit_index: 2 },
			LAYOUT.profile,
			recordingLogger(),
		);
		expect(content).toMatchObject({ title: 'NEO', tracedNumber: '555 0199', diveDigitIndex: 2 });
	});

	it('falls back to the last digit when the stored index is out of range', () => {
		const content = toIntroContent(
			{ ...SETTINGS, traced_number: '12 34', dive_digit_index: 9 },
			LAYOUT.profile,
			recordingLogger(),
		);
		expect(content?.diveDigitIndex).toBe(3);
	});

	it('has no intro when the timing is inconsistent or the number has no digit', () => {
		const records: RecordedLog[] = [];
		expect(
			toIntroContent(
				{ ...SETTINGS, phase3_letters_in_end_ms: 100 },
				LAYOUT.profile,
				recordingLogger(records),
			),
		).toBeNull();
		expect(
			toIntroContent(
				{ ...SETTINGS, traced_number: 'none' },
				LAYOUT.profile,
				recordingLogger(records),
			),
		).toBeNull();
		expect(records.map((record) => record.level)).toEqual(['warn', 'warn']);
	});
});

/** Engine of the intro contract, driven by the test. */
function fakeEngine(): {
	module: IntroModule;
	started: IntroOptions[];
	controllers: { skip: ReturnType<typeof vi.fn>; destroy: ReturnType<typeof vi.fn> }[];
} {
	const started: IntroOptions[] = [];
	const controllers: { skip: ReturnType<typeof vi.fn>; destroy: ReturnType<typeof vi.fn> }[] = [];
	return {
		started,
		controllers,
		module: {
			startIntro(options: IntroOptions): IntroController {
				started.push(options);
				const controller = {
					skip: vi.fn(() => options.onComplete()),
					destroy: vi.fn(),
					renderer: 'canvas2d' as const,
				};
				controllers.push(controller);
				return controller;
			},
		},
	};
}

/** Frame scheduler driven by the test: `present()` runs the callbacks waiting for a frame. */
function manualFrames(): {
	readonly schedule: FrameScheduler;
	present(): void;
	readonly waiting: number;
	readonly cancelled: number;
} {
	let callbacks: (() => void)[] = [];
	let cancelled = 0;
	return {
		schedule(callback) {
			callbacks.push(callback);
			return () => {
				if (callbacks.includes(callback)) {
					cancelled += 1;
					callbacks = callbacks.filter((waiting) => waiting !== callback);
				}
			};
		},
		present() {
			const due = callbacks;
			callbacks = [];
			for (const callback of due) {
				callback();
			}
		},
		get waiting() {
			return callbacks.length;
		},
		get cancelled() {
			return cancelled;
		},
	};
}

/** Frame scheduler that presents a frame at once. */
const immediateFrame: FrameScheduler = (callback) => {
	callback();
	return () => {};
};

function startOptions(onEnd: (outcome: IntroOutcome) => void): IntroStartOptions {
	const content = toIntroContent(SETTINGS, LAYOUT.profile, recordingLogger());
	return {
		container: {} as HTMLElement,
		content,
		reducedMotion: false,
		sound: null,
		showFps: false,
		onEnd,
	};
}

async function settle(): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('createIntroHost', () => {
	it('ends at once without a loader', async () => {
		const host = createIntroHost({ loader: null, scheduleAfterFrame: immediateFrame });
		const onEnd = vi.fn();
		host.start(startOptions(onEnd));
		expect(host.available).toBe(false);
		await settle();
		expect(onEnd).toHaveBeenCalledExactlyOnceWith('unavailable');
	});

	it('ends at once without content, and loads nothing', async () => {
		const loader = vi.fn(async () => fakeEngine().module);
		const host = createIntroHost({ loader, scheduleAfterFrame: immediateFrame });
		const onEnd = vi.fn();
		host.start({ ...startOptions(onEnd), content: null });
		await settle();
		expect(onEnd).toHaveBeenCalledExactlyOnceWith('unavailable');
		expect(loader).not.toHaveBeenCalled();
	});

	it('prefetches once at idle time and starts the engine with the content', async () => {
		const engine = fakeEngine();
		const loader = vi.fn(async () => engine.module);
		const idle: (() => void)[] = [];
		const host = createIntroHost({
			loader,
			scheduleIdle: (callback) => idle.push(callback),
			scheduleAfterFrame: immediateFrame,
		});
		host.prefetch();
		host.prefetch();
		expect(idle).toHaveLength(1);
		expect(loader).not.toHaveBeenCalled();
		idle[0]?.();
		expect(loader).toHaveBeenCalledTimes(1);
		host.prefetch();
		expect(idle).toHaveLength(1);
		const onEnd = vi.fn();
		const onPhaseChange = vi.fn();
		const session = host.start({ ...startOptions(onEnd), reducedMotion: true, onPhaseChange });
		await settle();
		expect(loader).toHaveBeenCalledTimes(1);
		expect(engine.started[0]).toMatchObject({ reducedMotion: true, sound: null, onPhaseChange });
		expect(engine.started[0]?.content.title).toBe('JANE DOE');
		expect(session.renderer).toBe('canvas2d');
		engine.started[0]?.onComplete();
		expect(onEnd).toHaveBeenCalledExactlyOnceWith('completed');
		expect(session.renderer).toBeNull();
	});

	it('does not prefetch without a loader, or once the engine is loading', () => {
		const idle = vi.fn();
		createIntroHost({ loader: null, scheduleIdle: idle }).prefetch();
		expect(idle).not.toHaveBeenCalled();
		const frames = manualFrames();
		const host = createIntroHost({
			loader: async () => fakeEngine().module,
			scheduleIdle: idle,
			scheduleAfterFrame: frames.schedule,
		});
		host.start(startOptions(vi.fn()));
		host.prefetch();
		expect(idle).not.toHaveBeenCalled();
	});

	it('loads again on the next prefetch after a failed one', async () => {
		const loader = vi
			.fn<() => Promise<IntroModule>>()
			.mockRejectedValueOnce(new Error('offline'))
			.mockResolvedValue(fakeEngine().module);
		const idle: (() => void)[] = [];
		const host = createIntroHost({ loader, scheduleIdle: (callback) => idle.push(callback) });
		host.prefetch();
		idle[0]?.();
		await settle();
		host.prefetch();
		expect(idle).toHaveLength(2);
		idle[1]?.();
		expect(loader).toHaveBeenCalledTimes(2);
	});

	it('loads the faces, then preloads the engine modules at low priority at idle time, then loads the engine', () => {
		const calls: string[] = [];
		const idle: (() => void)[] = [];
		const host = createIntroHost({
			loader: async () => {
				calls.push('load');
				return fakeEngine().module;
			},
			faces: ['BIZ UDGothic', 'Kosugi Maru'],
			scheduleIdle: (callback) => idle.push(callback),
			preloadModules: (paths) => calls.push(`modules ${paths.join(' ')}`),
			loadFaces: (families) => calls.push(`faces ${families.join(', ')}`),
		});
		host.prefetch(['/assets/intro.js', '/assets/three.js']);
		expect(calls).toEqual([]);
		idle[0]?.();
		expect(calls).toEqual([
			'faces BIZ UDGothic, Kosugi Maru',
			'modules /assets/intro.js /assets/three.js',
			'load',
		]);
	});

	it('loads and preloads nothing without faces and module paths, or once the intro has started loading the engine', () => {
		const preloadModules = vi.fn();
		const loadFaces = vi.fn();
		const idle: (() => void)[] = [];
		const loader = vi.fn(async () => fakeEngine().module);
		const host = createIntroHost({
			loader,
			scheduleIdle: (callback) => idle.push(callback),
			scheduleAfterFrame: manualFrames().schedule,
			preloadModules,
			loadFaces,
		});
		host.prefetch();
		idle[0]?.();
		expect(preloadModules).not.toHaveBeenCalled();
		expect(loadFaces).not.toHaveBeenCalled();
		expect(loader).toHaveBeenCalledTimes(1);

		const startedFirst = createIntroHost({
			loader,
			faces: ['BIZ UDGothic'],
			scheduleIdle: (callback) => idle.push(callback),
			scheduleAfterFrame: manualFrames().schedule,
			preloadModules,
			loadFaces,
		});
		startedFirst.prefetch(['/assets/intro.js']);
		startedFirst.start(startOptions(vi.fn()));
		expect(loadFaces).toHaveBeenCalledExactlyOnceWith(['BIZ UDGothic']);
		idle[1]?.();
		expect(preloadModules).not.toHaveBeenCalled();
		expect(loadFaces).toHaveBeenCalledTimes(1);
		expect(loader).toHaveBeenCalledTimes(2);
	});

	it('loads the faces when the intro starts, before the engine has loaded', async () => {
		const calls: string[] = [];
		const engine = fakeEngine();
		const host = createIntroHost({
			loader: async () => {
				calls.push('load');
				return engine.module;
			},
			faces: ['BIZ UDGothic', 'Kosugi Maru'],
			scheduleAfterFrame: immediateFrame,
			loadFaces: (families) => calls.push(`faces ${families.join(', ')}`),
		});
		host.start(startOptions(vi.fn()));
		expect(calls).toEqual(['faces BIZ UDGothic, Kosugi Maru', 'load']);
		await settle();
		expect(engine.started).toHaveLength(1);
	});

	it('loads no face without an engine or intro content', async () => {
		const idle = vi.fn();
		const loadFaces = vi.fn();
		const faces = ['BIZ UDGothic'];
		const withoutEngine = createIntroHost({
			loader: null,
			faces,
			scheduleIdle: idle,
			loadFaces,
		});
		withoutEngine.prefetch();
		withoutEngine.start(startOptions(vi.fn()));
		const withEngine = createIntroHost({
			loader: async () => fakeEngine().module,
			faces,
			scheduleIdle: idle,
			scheduleAfterFrame: immediateFrame,
			loadFaces,
		});
		withEngine.start({ ...startOptions(vi.fn()), content: null });
		await settle();
		expect(idle).not.toHaveBeenCalled();
		expect(loadFaces).not.toHaveBeenCalled();
	});

	it('starts a loaded engine only after the next frame is presented', async () => {
		const engine = fakeEngine();
		const frames = manualFrames();
		const host = createIntroHost({
			loader: async () => engine.module,
			scheduleAfterFrame: frames.schedule,
		});
		host.start(startOptions(vi.fn()));
		await settle();
		expect(frames.waiting).toBe(1);
		expect(engine.started).toHaveLength(0);
		frames.present();
		await settle();
		expect(engine.started).toHaveLength(1);
	});

	it('starts the engine when it arrives after the frame', async () => {
		const engine = fakeEngine();
		const { promise: loaded, resolve: arrive } = Promise.withResolvers<IntroModule>();
		const frames = manualFrames();
		const host = createIntroHost({ loader: () => loaded, scheduleAfterFrame: frames.schedule });
		host.start(startOptions(vi.fn()));
		frames.present();
		await settle();
		expect(engine.started).toHaveLength(0);
		arrive(engine.module);
		await settle();
		expect(engine.started).toHaveLength(1);
	});

	it('reports a skip once, through the engine', async () => {
		const engine = fakeEngine();
		const host = createIntroHost({
			loader: async () => engine.module,
			scheduleAfterFrame: immediateFrame,
		});
		const onEnd = vi.fn();
		const session = host.start(startOptions(onEnd));
		await settle();
		session.skip();
		session.skip();
		expect(engine.controllers[0]?.skip).toHaveBeenCalledTimes(1);
		expect(onEnd).toHaveBeenCalledExactlyOnceWith('skipped');
	});

	it('ends on a skip before the engine has loaded, and never starts it', async () => {
		const engine = fakeEngine();
		const host = createIntroHost({
			loader: async () => engine.module,
			scheduleAfterFrame: immediateFrame,
		});
		const onEnd = vi.fn();
		host.start(startOptions(onEnd)).skip();
		await settle();
		expect(onEnd).toHaveBeenCalledExactlyOnceWith('skipped');
		expect(engine.started).toHaveLength(0);
	});

	it('ends on a skip before the deferred start, cancels it and never starts the engine', async () => {
		const engine = fakeEngine();
		const frames = manualFrames();
		const host = createIntroHost({
			loader: async () => engine.module,
			scheduleAfterFrame: frames.schedule,
		});
		const onEnd = vi.fn();
		const session = host.start(startOptions(onEnd));
		await settle();
		session.skip();
		expect(onEnd).toHaveBeenCalledExactlyOnceWith('skipped');
		expect(frames.cancelled).toBe(1);
		frames.present();
		await settle();
		expect(engine.started).toHaveLength(0);
		expect(onEnd).toHaveBeenCalledTimes(1);
	});

	it('destroys before the deferred start without starting the engine or reporting an end', async () => {
		const engine = fakeEngine();
		const frames = manualFrames();
		const host = createIntroHost({
			loader: async () => engine.module,
			scheduleAfterFrame: frames.schedule,
		});
		const onEnd = vi.fn();
		host.start(startOptions(onEnd)).destroy();
		expect(frames.cancelled).toBe(1);
		frames.present();
		await settle();
		expect(engine.started).toHaveLength(0);
		expect(onEnd).not.toHaveBeenCalled();
	});

	it('ends when loading fails, before the frame, and loads again on the next start', async () => {
		const engine = fakeEngine();
		const loader = vi
			.fn<() => Promise<IntroModule>>()
			.mockRejectedValueOnce(new Error('offline'))
			.mockResolvedValue(engine.module);
		const frames = manualFrames();
		const host = createIntroHost({ loader, scheduleAfterFrame: frames.schedule });
		const first = vi.fn();
		host.start(startOptions(first));
		await settle();
		expect(first).toHaveBeenCalledExactlyOnceWith('load-failed');
		expect(frames.cancelled).toBe(1);
		const second = vi.fn();
		host.start(startOptions(second));
		frames.present();
		await settle();
		expect(loader).toHaveBeenCalledTimes(2);
		expect(engine.started).toHaveLength(1);
	});

	it('ends when the engine refuses to start', async () => {
		const host = createIntroHost({
			loader: async () => ({
				startIntro: () => {
					throw new Error('no renderer');
				},
			}),
			scheduleAfterFrame: immediateFrame,
		});
		const onEnd = vi.fn();
		host.start(startOptions(onEnd));
		await settle();
		expect(onEnd).toHaveBeenCalledExactlyOnceWith('start-failed');
	});

	it('destroys the engine without reporting an end', async () => {
		const engine = fakeEngine();
		const host = createIntroHost({
			loader: async () => engine.module,
			scheduleAfterFrame: immediateFrame,
		});
		const onEnd = vi.fn();
		const session = host.start(startOptions(onEnd));
		await settle();
		session.destroy();
		expect(engine.controllers[0]?.destroy).toHaveBeenCalledTimes(1);
		expect(onEnd).not.toHaveBeenCalled();
	});
});

/** Window of `idleAfterLoad` driven by the test: its `load` event, idle callbacks and timeouts. */
function idleHost(options: { readonly loaded: boolean; readonly idleCallbacks: boolean }): {
	readonly host: IdleHost;
	readonly calls: string[];
	load(): void;
	runIdle(): void;
	runTimeouts(): void;
} {
	const document: { readyState: DocumentReadyState } = {
		readyState: options.loaded ? 'complete' : 'loading',
	};
	const calls: string[] = [];
	const loadListeners: (() => void)[] = [];
	const idle: (() => void)[] = [];
	const timeouts: (() => void)[] = [];
	const host: IdleHost = {
		document,
		addEventListener: (_type, listener, listenerOptions) => {
			calls.push(`load listener, once: ${String(listenerOptions.once)}`);
			loadListeners.push(listener);
		},
		...(options.idleCallbacks
			? {
					requestIdleCallback: (
						callback: IdleRequestCallback,
						idleOptions?: IdleRequestOptions,
					) => {
						calls.push(`idle callback, timeout: ${String(idleOptions?.timeout)}`);
						idle.push(() => callback({ didTimeout: false, timeRemaining: () => 50 }));
						return idle.length;
					},
				}
			: {}),
		setTimeout: (callback, delay) => {
			calls.push(`timeout ${delay}`);
			timeouts.push(callback);
			return timeouts.length;
		},
	};
	return {
		host,
		calls,
		load: () => {
			document.readyState = 'complete';
			for (const listener of loadListeners.splice(0)) {
				listener();
			}
		},
		runIdle: () => {
			for (const callback of idle.splice(0)) {
				callback();
			}
		},
		runTimeouts: () => {
			for (const callback of timeouts.splice(0)) {
				callback();
			}
		},
	};
}

describe('idleAfterLoad', () => {
	it('waits for the load event, then for an idle period of at most 2 seconds', () => {
		const window = idleHost({ loaded: false, idleCallbacks: true });
		const callback = vi.fn();
		idleAfterLoad(window.host)(callback);
		window.runIdle();
		window.runTimeouts();
		expect(window.calls).toEqual(['load listener, once: true']);
		expect(callback).not.toHaveBeenCalled();
		window.load();
		expect(window.calls).toEqual(['load listener, once: true', 'idle callback, timeout: 2000']);
		expect(callback).not.toHaveBeenCalled();
		window.runIdle();
		expect(callback).toHaveBeenCalledOnce();
	});

	it('waits for an idle period at once when the document has loaded', () => {
		const window = idleHost({ loaded: true, idleCallbacks: true });
		const callback = vi.fn();
		idleAfterLoad(window.host)(callback);
		expect(window.calls).toEqual(['idle callback, timeout: 2000']);
		window.runIdle();
		expect(callback).toHaveBeenCalledOnce();
	});

	it('uses a zero-delay timeout after the load event without idle callbacks', () => {
		const window = idleHost({ loaded: false, idleCallbacks: false });
		const callback = vi.fn();
		idleAfterLoad(window.host)(callback);
		window.runTimeouts();
		expect(callback).not.toHaveBeenCalled();
		window.load();
		expect(window.calls).toEqual(['load listener, once: true', 'timeout 0']);
		window.runTimeouts();
		expect(callback).toHaveBeenCalledOnce();
	});
});

/** Window of `afterNextFrame` driven by the test. */
function fakeFrameHost(withScheduler: boolean): {
	readonly host: FrameHost;
	readonly frames: Map<number, FrameRequestCallback>;
	readonly tasks: (() => void)[];
	readonly priorities: (TaskPriority | undefined)[];
} {
	const frames = new Map<number, FrameRequestCallback>();
	const tasks: (() => void)[] = [];
	const priorities: (TaskPriority | undefined)[] = [];
	let nextFrame = 1;
	class FakeChannel {
		readonly port1 = {
			onmessage: null as (() => void) | null,
			close: (): void => {},
		};
		readonly port2 = {
			postMessage: (): void => {
				tasks.push(() => this.port1.onmessage?.());
			},
		};
	}
	const scheduler: Pick<Scheduler, 'postTask'> = {
		postTask<T>(callback: () => T, options?: SchedulerPostTaskOptions): Promise<T> {
			priorities.push(options?.priority);
			return new Promise<T>((resolve) => {
				tasks.push(() => resolve(callback()));
			});
		},
	};
	const host: FrameHost = {
		requestAnimationFrame(callback) {
			const handle = nextFrame;
			nextFrame += 1;
			frames.set(handle, callback);
			return handle;
		},
		cancelAnimationFrame(handle) {
			frames.delete(handle);
		},
		MessageChannel: FakeChannel as unknown as typeof MessageChannel,
		...(withScheduler ? { scheduler } : {}),
	};
	return { host, frames, tasks, priorities };
}

function runFrames(frames: Map<number, FrameRequestCallback>): void {
	const due = [...frames.values()];
	frames.clear();
	for (const frame of due) {
		frame(0);
	}
}

describe('afterNextFrame', () => {
	it('runs the callback in a user-visible task posted from the next frame', () => {
		const { host, frames, tasks, priorities } = fakeFrameHost(true);
		const callback = vi.fn();
		afterNextFrame(host)(callback);
		expect(tasks).toHaveLength(0);
		runFrames(frames);
		expect(callback).not.toHaveBeenCalled();
		expect(priorities).toEqual(['user-visible']);
		tasks.shift()?.();
		expect(callback).toHaveBeenCalledTimes(1);
	});

	it('posts the task as a channel message without scheduler.postTask', () => {
		const { host, frames, tasks } = fakeFrameHost(false);
		const callback = vi.fn();
		afterNextFrame(host)(callback);
		runFrames(frames);
		expect(callback).not.toHaveBeenCalled();
		tasks.shift()?.();
		expect(callback).toHaveBeenCalledTimes(1);
	});

	it('never runs a callback cancelled before the frame or before the task', () => {
		const { host, frames, tasks } = fakeFrameHost(true);
		const beforeFrame = vi.fn();
		afterNextFrame(host)(beforeFrame)();
		expect(frames.size).toBe(0);
		const beforeTask = vi.fn();
		const cancel = afterNextFrame(host)(beforeTask);
		runFrames(frames);
		cancel();
		for (const task of tasks.splice(0)) {
			task();
		}
		expect(beforeFrame).not.toHaveBeenCalled();
		expect(beforeTask).not.toHaveBeenCalled();
	});
});

describe('gate', () => {
	it('reads the session marker', () => {
		expect(introSeen(null)).toBe(false);
		expect(introSeen('a=1; ja_intro=seen')).toBe(true);
		expect(introSeen('ja_intro=other')).toBe(false);
	});

	it('shows the gate to browsers on their first visit only', () => {
		const browser = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36';
		const request = (headers: Record<string, string>) =>
			new Request('http://localhost/', { headers });
		expect(showsGate(request({ 'user-agent': browser }), false)).toBe(true);
		expect(showsGate(request({ 'user-agent': browser }), true)).toBe(false);
		expect(showsGate(request({ 'user-agent': browser, cookie: 'ja_intro=seen' }), false)).toBe(
			false,
		);
		expect(showsGate(request({ 'user-agent': 'Googlebot/2.1' }), false)).toBe(false);
		expect(showsGate(request({}), false)).toBe(false);
	});

	it('replays the last action recorded before hydration', () => {
		vi.stubGlobal('window', {
			jaGate: { actions: ['connect', 'skip'], ready: false, failed: false },
		});
		expect(takeQueuedGateActions()).toEqual({ action: 'skip', soundEnabled: null });
		expect(takeQueuedGateActions()).toEqual({ action: null, soundEnabled: null });
		vi.unstubAllGlobals();
	});
});

describe('dataKey', () => {
	const key = (path: string) => dataKey(new URL(path, 'http://localhost'));

	it('keeps the data when only the screen changes', () => {
		expect(key('/skills?page=2')).toBe(key('/skills'));
		expect(key('/skills')).toBe(key('/skills?page=2'));
	});

	it('loads the data again otherwise', () => {
		expect(key('/projects')).not.toBe(key('/skills'));
		expect(key('/skills?fps')).not.toBe(key('/skills'));
	});
});
