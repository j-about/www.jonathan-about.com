import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import {
	FakeAudioBufferSourceNode,
	FakeAudioContext,
	FakeGainNode,
	FakeOscillatorNode,
	FakeWaveShaperNode,
} from '../test/fake-web-audio.ts';
import { CRACKLE, HUM, MASTER, RELAY_CLICK, THUMP, TICK } from './design.ts';
import { createSoundEngine, type SoundEngineOptions } from './engine.ts';
import type { SoundEngineError } from './errors.ts';
import { dbToGain, gainToDb } from './levels.ts';
import { HUM_GAIN } from './synthesis.ts';

interface Harness {
	readonly engine: ReturnType<typeof createSoundEngine>;
	readonly factory: Mock<() => FakeAudioContext>;
	readonly errors: SoundEngineError[];
	/** The single context the engine created. */
	context(): FakeAudioContext;
}

function setup(
	options: Partial<SoundEngineOptions> = {},
	prepare: (context: FakeAudioContext) => void = () => undefined,
): Harness {
	const contexts: FakeAudioContext[] = [];
	const errors: SoundEngineError[] = [];
	const factory = vi.fn(() => {
		const context = new FakeAudioContext();
		prepare(context);
		contexts.push(context);
		return context;
	});
	const engine = createSoundEngine({
		enabled: true,
		reducedMotion: false,
		seed: 7,
		audioContextFactory: factory,
		onError: (error) => {
			errors.push(error);
		},
		...options,
	});
	return {
		engine,
		factory,
		errors,
		context: () => {
			expect(contexts).toHaveLength(1);
			const [context] = contexts;
			if (context === undefined) {
				throw new Error('No context was created.');
			}
			return context;
		},
	};
}

/** The on/off gain: the only node connected to the destination. */
function outputGain(context: FakeAudioContext): FakeGainNode {
	const [output] = context.destination.inputs;
	if (!(output instanceof FakeGainNode)) {
		throw new Error('The destination is not fed by a gain node.');
	}
	return output;
}

/** Oscillators of the hum: the only ones built from an unnormalised periodic wave. */
function humOscillators(context: FakeAudioContext): FakeOscillatorNode[] {
	return context
		.nodesOf(FakeOscillatorNode)
		.filter(
			(oscillator) =>
				oscillator.periodicWave !== null &&
				context.periodicWaves.get(oscillator.periodicWave)?.disableNormalization === true,
		);
}

function humPlayingAt(context: FakeAudioContext, time: number): boolean {
	return humOscillators(context).some((oscillator) => oscillator.playingAt(time));
}

function thumpOscillators(context: FakeAudioContext): FakeOscillatorNode[] {
	return context
		.nodesOf(FakeOscillatorNode)
		.filter((oscillator) => oscillator.frequency.events[0]?.value === THUMP.startHz);
}

function crackleSources(context: FakeAudioContext): FakeAudioBufferSourceNode[] {
	return context.nodesOf(FakeAudioBufferSourceNode).filter((source) => source.loop);
}

function tickSources(context: FakeAudioContext): FakeAudioBufferSourceNode[] {
	const tickLength = Math.round(TICK.bufferLengthS * context.sampleRate);
	return context
		.nodesOf(FakeAudioBufferSourceNode)
		.filter((source) => !source.loop && source.buffer?.length === tickLength);
}

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

describe('before unlock', () => {
	it('creates no audio context and never throws', () => {
		const { engine, factory, errors } = setup();
		expect(() => {
			engine.powerOn();
			engine.startHum();
			engine.crackle(200);
			engine.tick();
			engine.stopHum();
			engine.setReducedMotion(true);
			engine.setSuspended(true);
			engine.setSuspended(false);
			engine.setEnabled(false);
			engine.setEnabled(true);
		}).not.toThrow();
		vi.runAllTimers();
		expect(factory).not.toHaveBeenCalled();
		expect(errors).toEqual([]);
	});

	it('exposes the enabled preference', () => {
		const { engine } = setup({ enabled: false });
		expect(engine.enabled).toBe(false);
		engine.setEnabled(true);
		expect(engine.enabled).toBe(true);
	});
});

describe('unlock', () => {
	it('creates one context, resumes it and resolves', async () => {
		const { engine, factory, context } = setup();
		await engine.unlock();
		await engine.unlock();
		expect(factory).toHaveBeenCalledTimes(1);
		expect(context().state).toBe('running');
		expect(context().resumeCalls).toBe(1);
	});

	it('starts a hum requested before unlock once unlock resolves', async () => {
		const { engine, factory, context } = setup();
		engine.startHum();
		expect(factory).not.toHaveBeenCalled();
		await engine.unlock();
		const ctx = context();
		ctx.advance(3);
		expect(humPlayingAt(ctx, ctx.currentTime)).toBe(true);
		const [fundamental] = humOscillators(ctx);
		expect(fundamental?.frequency.value).toBe(HUM.fundamentalHz);
	});

	it('creates no context while sound is off, and starts the requested hum when switched on', async () => {
		const { engine, factory, context } = setup({ enabled: false });
		engine.startHum();
		await engine.unlock();
		expect(factory).not.toHaveBeenCalled();
		engine.setEnabled(true);
		await vi.runAllTimersAsync();
		const ctx = context();
		expect(ctx.state).toBe('running');
		expect(humPlayingAt(ctx, 1)).toBe(true);
	});

	it('plays sounds requested while the context starts once it runs', async () => {
		const { engine, context } = setup({}, (ctx) => {
			ctx.resumeBehaviour = 'pending';
		});
		const unlocked = engine.unlock();
		engine.powerOn();
		const ctx = context();
		expect(thumpOscillators(ctx)).toEqual([]);
		ctx.start();
		await unlocked;
		expect(thumpOscillators(ctx)).toHaveLength(1);
		expect(thumpOscillators(ctx)[0]?.startTime).toBeCloseTo(ctx.currentTime, 1);
	});

	it('keeps the sounds held for a start requested during a click or key press across later unlocks', async () => {
		const { engine, context } = setup({ userActivation: { isActive: true } }, (ctx) => {
			ctx.resumeBehaviour = 'pending';
		});
		void engine.unlock();
		void engine.unlock();
		engine.powerOn();
		void engine.unlock();
		void engine.unlock();
		const ctx = context();
		expect(ctx.resumeCalls).toBe(4);
		ctx.start();
		await vi.runAllTimersAsync();
		expect(thumpOscillators(ctx)).toHaveLength(1);
	});

	it('plays the sounds held for a start when the browser does not tell whether the page has transient activation', async () => {
		const { engine, context } = setup({ userActivation: null }, (ctx) => {
			ctx.resumeBehaviour = 'pending';
		});
		void engine.unlock();
		engine.powerOn();
		void engine.unlock();
		const ctx = context();
		ctx.start();
		await vi.runAllTimersAsync();
		expect(thumpOscillators(ctx)).toHaveLength(1);
	});

	it('reads transient activation from navigator.userActivation by default', async () => {
		const activation = { isActive: false };
		vi.stubGlobal('navigator', { userActivation: activation });
		try {
			const { engine, context } = setup({}, (ctx) => {
				ctx.resumeBehaviour = 'pending';
			});
			void engine.unlock();
			engine.powerOn();
			activation.isActive = true;
			void engine.unlock();
			const ctx = context();
			ctx.start();
			await vi.runAllTimersAsync();
			expect(thumpOscillators(ctx)).toEqual([]);
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it('starts on the next unlock when the browser refuses a start requested without transient activation, dropping the sounds requested meanwhile', async () => {
		const activation = { isActive: false };
		const { engine, context } = setup({ userActivation: activation }, (ctx) => {
			ctx.resumeBehaviour = 'pending';
		});
		engine.startHum();
		void engine.unlock();
		engine.powerOn();
		engine.crackle(150);
		engine.tick();
		const ctx = context();
		expect(ctx.state).toBe('suspended');

		activation.isActive = true;
		ctx.resumeBehaviour = 'resolve';
		await engine.unlock();
		expect(ctx.state).toBe('running');
		expect(ctx.resumeCalls).toBe(2);
		expect(thumpOscillators(ctx), 'the thump requested before').toEqual([]);
		expect(crackleSources(ctx), 'the crackle requested before').toEqual([]);
		expect(tickSources(ctx), 'the tick requested before').toEqual([]);
		ctx.advance(3);
		expect(humPlayingAt(ctx, ctx.currentTime)).toBe(true);

		engine.powerOn();
		expect(thumpOscillators(ctx), 'a thump requested once it runs').toHaveLength(1);
	});

	it('drops the sounds held for a start when sound is switched off meanwhile', async () => {
		const { engine, context } = setup({}, (ctx) => {
			ctx.resumeBehaviour = 'pending';
		});
		const unlocked = engine.unlock();
		engine.powerOn();
		engine.setEnabled(false);
		const ctx = context();
		ctx.start();
		await unlocked;
		await vi.runAllTimersAsync();
		expect(ctx.state).toBe('suspended');
		ctx.resumeBehaviour = 'resolve';
		engine.setEnabled(true);
		await vi.runAllTimersAsync();
		expect(ctx.state).toBe('running');
		expect(thumpOscillators(ctx)).toEqual([]);
	});

	it('reports a context that cannot be created and stays silent', async () => {
		const errors: SoundEngineError[] = [];
		const engine = createSoundEngine({
			enabled: true,
			reducedMotion: false,
			audioContextFactory: () => {
				throw new Error('NotSupportedError');
			},
			onError: (error) => {
				errors.push(error);
			},
		});
		await expect(engine.unlock()).resolves.toBeUndefined();
		await expect(engine.unlock()).resolves.toBeUndefined();
		engine.powerOn();
		engine.startHum();
		expect(errors.map((error) => error.code)).toEqual(['context-failed']);
	});

	it('reports a missing Web Audio API with the default factory', async () => {
		const errors: SoundEngineError[] = [];
		const engine = createSoundEngine({
			enabled: true,
			reducedMotion: false,
			onError: (error) => {
				errors.push(error);
			},
		});
		await engine.unlock();
		expect(errors.map((error) => error.code)).toEqual(['unsupported']);
	});

	it('reports a refused resume without rejecting', async () => {
		const { engine, errors } = setup({}, (ctx) => {
			ctx.resumeBehaviour = 'reject';
		});
		await expect(engine.unlock()).resolves.toBeUndefined();
		expect(errors.map((error) => error.code)).toEqual(['resume-failed']);
	});
});

describe('master chain', () => {
	it('passes quiet signals unchanged and limits loud ones below -1 dBFS', async () => {
		const { engine, context } = setup();
		await engine.unlock();
		const ctx = context();
		const limiters = ctx.nodesOf(FakeWaveShaperNode);
		expect(limiters).toHaveLength(1);
		const [limiter] = limiters;
		if (limiter === undefined) {
			throw new Error('No limiter was created.');
		}
		expect(limiter.oversample).toBe('none');
		expect(limiter.outputs).toEqual([outputGain(ctx)]);
		for (const level of [0, 0.001, -0.1, 0.25, -0.5, dbToGain(MASTER.limiterKneeDbfs) - 0.001]) {
			expect(limiter.shape(level)).toBeCloseTo(level, 6);
		}
		for (const level of [0.8, 1, 4, -1, -10]) {
			expect(Math.abs(limiter.shape(level))).toBeLessThanOrEqual(
				dbToGain(MASTER.limiterCeilingDbfs),
			);
		}
		expect(outputGain(ctx).gain.value).toBe(1);
	});
});

describe('hum', () => {
	it('stays below 8 kHz: harmonics of 50 Hz up to 300 Hz and a 100.4 Hz shimmer', async () => {
		const { engine, context } = setup();
		engine.startHum();
		await engine.unlock();
		const ctx = context();
		const [fundamental] = humOscillators(ctx);
		const wave = fundamental?.periodicWave ? ctx.periodicWaves.get(fundamental.periodicWave) : null;
		expect(wave?.imag.length).toBe(HUM.harmonics.length + 1);
		expect(HUM.fundamentalHz * HUM.harmonics.length).toBeLessThan(8000);
		const frequencies = ctx
			.nodesOf(FakeOscillatorNode)
			.map((oscillator) => oscillator.frequency.value);
		expect(Math.max(...frequencies)).toBeLessThan(8000);
	});

	it('rises to an RMS level of -30 dBFS', async () => {
		const { engine, context } = setup();
		engine.startHum();
		await engine.unlock();
		const ctx = context();
		const envelope = humOscillators(ctx)[0]?.outputs[0];
		expect(envelope).toBeInstanceOf(FakeGainNode);
		if (envelope instanceof FakeGainNode) {
			expect(envelope.gain.valueAt(0.01)).toBe(0);
			expect(envelope.gain.valueAt(10)).toBeCloseTo(HUM_GAIN, 6);
		}
		const rms =
			HUM_GAIN *
			Math.sqrt([...HUM.harmonics, HUM.shimmerAmplitude].reduce((sum, a) => sum + a * a, 0) / 2);
		expect(gainToDb(rms)).toBeCloseTo(HUM.levelDbfs, 6);
	});

	it('does not start twice and fades out on stop', async () => {
		const { engine, context } = setup();
		await engine.unlock();
		engine.startHum();
		engine.startHum();
		const ctx = context();
		expect(humOscillators(ctx)).toHaveLength(1);
		ctx.advance(4);
		engine.stopHum();
		const [oscillator] = humOscillators(ctx);
		expect(oscillator?.stopTime).toBeGreaterThan(ctx.currentTime);
		expect(oscillator?.stopTime).toBeLessThanOrEqual(
			ctx.currentTime + 8 * HUM.releaseTimeConstantS,
		);
		const envelope = oscillator?.outputs[0];
		if (envelope instanceof FakeGainNode) {
			expect(envelope.gain.valueAt(ctx.currentTime)).toBeCloseTo(HUM_GAIN, 3);
			expect(envelope.gain.valueAt(ctx.currentTime + 2)).toBeLessThan(HUM_GAIN * 0.001);
		}
	});
});

describe('setEnabled', () => {
	it('fades the output to silence at once, stops the voices and suspends the context', async () => {
		const { engine, context } = setup();
		engine.startHum();
		await engine.unlock();
		const ctx = context();
		ctx.advance(2);
		engine.crackle(5000);
		ctx.advance(0.5);
		engine.setEnabled(false);
		const now = ctx.currentTime;
		const gain = outputGain(ctx).gain;
		expect(gain.valueAt(now)).toBeCloseTo(1, 6);
		expect(gain.valueAt(now + 0.005)).toBeGreaterThan(0.2);
		expect(gain.valueAt(now + 0.1)).toBeLessThan(0.01);
		for (const source of [...humOscillators(ctx), ...crackleSources(ctx)]) {
			expect(source.stopTime).toBeLessThanOrEqual(now + 8 * MASTER.muteTimeConstantS + 1e-9);
		}
		await vi.advanceTimersByTimeAsync(MASTER.suspendDelayMs);
		expect(ctx.state).toBe('suspended');
		expect(ctx.suspendCalls).toBe(1);
	});

	it('restarts the hum when switched back on only if it was requested', async () => {
		const { engine, context } = setup();
		engine.startHum();
		await engine.unlock();
		const ctx = context();
		ctx.advance(1);
		engine.setEnabled(false);
		await vi.advanceTimersByTimeAsync(MASTER.suspendDelayMs);
		ctx.advance(1);
		engine.setEnabled(true);
		await vi.runAllTimersAsync();
		expect(ctx.state).toBe('running');
		expect(humOscillators(ctx)).toHaveLength(2);
		expect(humPlayingAt(ctx, ctx.currentTime + 1)).toBe(true);
		expect(outputGain(ctx).gain.valueAt(ctx.currentTime + 1)).toBeCloseTo(1, 3);

		engine.stopHum();
		ctx.advance(3);
		engine.setEnabled(false);
		engine.setEnabled(true);
		await vi.runAllTimersAsync();
		expect(humPlayingAt(ctx, ctx.currentTime + 1)).toBe(false);
	});

	it('ignores one-shot sounds while sound is off', async () => {
		const { engine, context } = setup();
		await engine.unlock();
		engine.setEnabled(false);
		const ctx = context();
		const before = ctx.nodes.length;
		engine.powerOn();
		engine.crackle(300);
		engine.tick();
		engine.startHum();
		expect(ctx.nodes.length).toBe(before);
	});
});

describe('setSuspended', () => {
	it('suspends the context while the tab is hidden and resumes it afterwards', async () => {
		const { engine, context } = setup();
		engine.startHum();
		await engine.unlock();
		const ctx = context();
		ctx.advance(1);
		engine.setSuspended(true);
		expect(outputGain(ctx).gain.valueAt(ctx.currentTime + 0.1)).toBeLessThan(0.01);
		await vi.advanceTimersByTimeAsync(MASTER.suspendDelayMs);
		expect(ctx.state).toBe('suspended');

		const before = ctx.nodes.length;
		engine.powerOn();
		engine.tick();
		engine.crackle(100);
		expect(ctx.nodes.length).toBe(before);

		engine.setSuspended(false);
		await vi.runAllTimersAsync();
		expect(ctx.state).toBe('running');
		expect(ctx.resumeCalls).toBe(2);
		expect(outputGain(ctx).gain.valueAt(ctx.currentTime + 1)).toBeCloseTo(1, 3);
		expect(humOscillators(ctx)).toHaveLength(1);
		expect(humPlayingAt(ctx, ctx.currentTime + 1)).toBe(true);
	});

	it('keeps the context suspended when the tab shows again while sound is off', async () => {
		const { engine, context } = setup();
		await engine.unlock();
		engine.setEnabled(false);
		engine.setSuspended(true);
		await vi.runAllTimersAsync();
		engine.setSuspended(false);
		await vi.runAllTimersAsync();
		expect(context().state).toBe('suspended');
		expect(context().resumeCalls).toBe(1);
	});
});

describe('reduced motion', () => {
	it('mutes crackle and ticks but keeps the thump and the hum', async () => {
		const { engine, context } = setup({ reducedMotion: true });
		await engine.unlock();
		const ctx = context();
		engine.powerOn();
		engine.startHum();
		engine.crackle(500);
		engine.tick();
		expect(thumpOscillators(ctx)).toHaveLength(1);
		expect(humOscillators(ctx)).toHaveLength(1);
		expect(crackleSources(ctx)).toHaveLength(0);
		expect(tickSources(ctx)).toHaveLength(0);
		const relayLength = Math.round(RELAY_CLICK.lengthS * ctx.sampleRate);
		expect(ctx.buffers.map((buffer) => buffer.length)).toEqual([relayLength]);
	});

	it('follows changes of the setting and cuts a running crackle', async () => {
		const { engine, context } = setup();
		await engine.unlock();
		const ctx = context();
		engine.crackle(6000);
		const [crackle] = crackleSources(ctx);
		engine.setReducedMotion(true);
		expect(crackle?.stopTime).toBeLessThanOrEqual(ctx.currentTime + 8 * MASTER.muteTimeConstantS);
		engine.tick();
		expect(tickSources(ctx)).toHaveLength(0);
		engine.setReducedMotion(false);
		engine.tick();
		expect(tickSources(ctx)).toHaveLength(1);
	});
});

describe('crackle', () => {
	it('generates its noise buffers once and reuses them', async () => {
		const { engine, context } = setup();
		await engine.unlock();
		const ctx = context();
		const pool = [...ctx.buffers];
		expect(pool.filter((buffer) => buffer.length === ctx.sampleRate)).toHaveLength(
			CRACKLE.bufferCount,
		);
		for (let burst = 0; burst < 10; burst += 1) {
			engine.crackle(120);
			ctx.advance(0.5);
		}
		expect(ctx.buffers).toEqual(pool);
		const sources = crackleSources(ctx);
		expect(sources).toHaveLength(10);
		for (const source of sources) {
			expect(pool).toContain(source.buffer);
		}
	});

	it('shapes each burst with a click-free envelope and limits overlapping bursts', async () => {
		const { engine, context } = setup();
		await engine.unlock();
		const ctx = context();
		for (let burst = 0; burst < 5; burst += 1) {
			engine.crackle(2000);
		}
		const sources = crackleSources(ctx);
		expect(sources).toHaveLength(CRACKLE.maxVoices);
		const [source] = sources;
		const start = source?.startTime ?? 0;
		expect(source?.stopTime).toBeCloseTo(start + 2, 6);
		const envelope = findEnvelope(source);
		expect(envelope?.gain.valueAt(start)).toBe(0);
		expect(envelope?.gain.valueAt(start + 1)).toBeCloseTo(dbToGain(CRACKLE.peakDbfs), 6);
		expect(envelope?.gain.valueAt(start + 2)).toBe(0);
	});

	it('ignores invalid durations', async () => {
		const { engine, context, errors } = setup();
		await engine.unlock();
		engine.crackle(Number.NaN);
		engine.crackle(-5);
		engine.crackle(0);
		engine.crackle(Number.POSITIVE_INFINITY);
		expect(crackleSources(context())).toHaveLength(0);
		expect(errors).toEqual([]);
	});
});

/** Follows a crackle source through its two filters to its envelope gain. */
function findEnvelope(source: FakeAudioBufferSourceNode | undefined): FakeGainNode | null {
	let node = source?.outputs[0];
	while (node !== undefined && !(node instanceof FakeGainNode)) {
		node = 'outputs' in node ? node.outputs[0] : undefined;
	}
	return node instanceof FakeGainNode ? node : null;
}

describe('ticks', () => {
	it('throttles typing at 50 characters per second to at most 25 ticks per second', async () => {
		const { engine, context } = setup();
		await engine.unlock();
		const ctx = context();
		for (let character = 0; character < 50; character += 1) {
			ctx.currentTime = character * 0.02;
			engine.tick();
		}
		const ticks = tickSources(ctx);
		expect(ticks).toHaveLength(25);
	});

	it('varies slightly from tick to tick, reproducibly for a given seed', async () => {
		const rates = async (seed: number): Promise<number[]> => {
			const { engine, context } = setup({ seed });
			await engine.unlock();
			const ctx = context();
			for (let index = 0; index < 8; index += 1) {
				engine.tick();
				ctx.advance(0.1);
			}
			return tickSources(ctx).map((source) => source.playbackRate.value);
		};
		const first = await rates(42);
		expect(await rates(42)).toEqual(first);
		expect(await rates(43)).not.toEqual(first);
		expect(new Set(first).size).toBeGreaterThan(1);
		for (const rate of first) {
			expect(rate).toBeGreaterThanOrEqual(TICK.playbackRateMin);
			expect(rate).toBeLessThan(TICK.playbackRateMax);
		}
	});
});

describe('power on', () => {
	it('plays the thump, the relay click and the degauss swell', async () => {
		const { engine, context } = setup();
		await engine.unlock();
		engine.powerOn();
		const ctx = context();
		const [thump] = thumpOscillators(ctx);
		expect(thump?.frequency.valueAt(1)).toBeCloseTo(THUMP.endHz, 6);
		const normalisedWaves = ctx
			.nodesOf(FakeOscillatorNode)
			.filter(
				(oscillator) =>
					oscillator.periodicWave !== null &&
					ctx.periodicWaves.get(oscillator.periodicWave)?.disableNormalization === false,
			);
		expect(normalisedWaves).toHaveLength(1);
		const relayLength = Math.round(RELAY_CLICK.lengthS * ctx.sampleRate);
		expect(
			ctx
				.nodesOf(FakeAudioBufferSourceNode)
				.filter((source) => source.buffer?.length === relayLength),
		).toHaveLength(1);
		for (const oscillator of ctx.nodesOf(FakeOscillatorNode)) {
			expect(oscillator.stopTime).not.toBeNull();
		}
	});
});
