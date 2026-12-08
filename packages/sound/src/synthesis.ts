/**
 * Builders of the signal graph. Each function creates the nodes of one voice
 * on any BaseAudioContext, real-time or offline, and schedules it at an
 * absolute context time. The engine uses them on its AudioContext; the
 * harness uses the very same functions on an OfflineAudioContext to measure
 * what they produce.
 */
import { CRACKLE, DEGAUSS, HUM, MASTER, RELAY_CLICK, THUMP, TICK } from './design.ts';
import { dbToGain, partialsRms, softLimiterCurve } from './levels.ts';
import { type RandomSource, randomBetween } from './random.ts';
import type {
	AudioBufferLike,
	AudioNodeLike,
	AudioParamLike,
	AudioScheduledSourceNodeLike,
	BaseAudioContextLike,
	BiquadFilterNodeLike,
	GainNodeLike,
} from './web-audio.ts';

/** Nodes shared by every voice, from the summing input to the destination. */
export interface MasterChain {
	/** Summing point of every voice. */
	readonly input: AudioNodeLike;
	/** Input of the typing ticks, shaped by a band-pass filter shared by all ticks. */
	readonly tickInput: AudioNodeLike;
	/** On/off gain in front of the destination. */
	readonly output: GainNodeLike;
}

/** A sustained voice that can be faded out and stopped. */
export interface ReleasableVoice {
	/** Fades the voice to silence from `at` with the given time constant, then stops its sources. */
	release(at: number, timeConstantS: number): void;
}

/** A voice with a known end time. */
export interface TimedVoice extends ReleasableVoice {
	readonly endTime: number;
}

/** After this many time constants an exponential fade is below -69 dB. */
const RELEASE_TIME_CONSTANTS = 8;

/** Gain that gives the hum its RMS level, from the amplitudes of its partials. */
export const HUM_GAIN =
	dbToGain(HUM.levelDbfs) / partialsRms([...HUM.harmonics, HUM.shimmerAmplitude]);

function createFilter(
	context: BaseAudioContextLike,
	type: BiquadFilterType,
	frequencyHz: number,
	q: number,
): BiquadFilterNodeLike {
	const filter = context.createBiquadFilter();
	filter.type = type;
	filter.frequency.value = frequencyHz;
	filter.Q.value = q;
	return filter;
}

function createGain(context: BaseAudioContextLike, gain: number): GainNodeLike {
	const node = context.createGain();
	node.gain.value = gain;
	return node;
}

/** Chains nodes in order: each node is connected to the next one. */
function chain(...nodes: readonly AudioNodeLike[]): void {
	for (let index = 1; index < nodes.length; index += 1) {
		const from = nodes[index - 1];
		const to = nodes[index];
		if (from !== undefined && to !== undefined) {
			from.connect(to);
		}
	}
}

/** Holds the parameter at its current value from `at`, then fades it towards zero. */
function fadeOut(param: AudioParamLike, at: number, timeConstantS: number): void {
	param.cancelScheduledValues(at);
	param.setValueAtTime(param.value, at);
	param.setTargetAtTime(0, at, timeConstantS);
}

function releaser(
	envelope: AudioParamLike,
	sources: readonly AudioScheduledSourceNodeLike[],
	latestStop: number,
): (at: number, timeConstantS: number) => void {
	return (at, timeConstantS) => {
		fadeOut(envelope, at, timeConstantS);
		const stopAt = Math.min(latestStop, at + timeConstantS * RELEASE_TIME_CONSTANTS);
		for (const source of sources) {
			source.stop(stopAt);
		}
	};
}

/** Transfer curve of the master limiter; each WaveShaperNode keeps its own copy of it. */
const LIMITER_CURVE = softLimiterCurve(
	MASTER.limiterKneeDbfs,
	MASTER.limiterCeilingDbfs,
	MASTER.limiterCurveLength,
);

/**
 * Builds the master chain: master gain, soft limiter and the on/off gain,
 * connected to the context's destination.
 *
 * The limiter is a memoryless WaveShaperNode: up to -6 dBFS it is the
 * identity, so it adds no latency, no gain change and no start-up transient,
 * and no sample leaves it above -1 dBFS.
 */
export function createMasterChain(context: BaseAudioContextLike, outputGain: number): MasterChain {
	const input = createGain(context, dbToGain(MASTER.levelDb));
	const limiter = context.createWaveShaper();
	limiter.curve = LIMITER_CURVE;
	limiter.oversample = 'none';
	const output = createGain(context, outputGain);
	chain(input, limiter, output, context.destination);

	const tickBand = createFilter(context, 'bandpass', TICK.bandpassHz, TICK.bandpassQ);
	const tickLowpass = createFilter(context, 'lowpass', TICK.lowpassHz, Math.SQRT1_2);
	chain(tickBand, tickLowpass, input);

	return { input, tickInput: tickBand, output };
}

/** Sine series with the given amplitudes for harmonics 1, 2, 3 and so on. */
function harmonicSeries(
	context: BaseAudioContextLike,
	amplitudes: readonly number[],
	normalize: boolean,
): PeriodicWave {
	const real = new Float32Array(amplitudes.length + 1);
	const imag = new Float32Array(amplitudes.length + 1);
	amplitudes.forEach((amplitude, index) => {
		imag[index + 1] = amplitude;
	});
	return context.createPeriodicWave(real, imag, { disableNormalization: !normalize });
}

/**
 * Starts the hum at `when`: one oscillator carries the 50 Hz harmonic series
 * (nothing above 300 Hz), a second sine at 100.4 Hz adds a slow shimmer, and
 * the envelope rises to the hum level with a gentle exponential attack.
 */
export function startHum(
	context: BaseAudioContextLike,
	destination: AudioNodeLike,
	when: number,
): ReleasableVoice {
	const fundamental = context.createOscillator();
	fundamental.setPeriodicWave(harmonicSeries(context, HUM.harmonics, false));
	fundamental.frequency.value = HUM.fundamentalHz;

	const shimmer = context.createOscillator();
	shimmer.type = 'sine';
	shimmer.frequency.value = HUM.shimmerHz;
	const shimmerLevel = createGain(context, HUM.shimmerAmplitude);

	const envelope = createGain(context, 0);
	envelope.gain.setValueAtTime(0, when);
	envelope.gain.setTargetAtTime(HUM_GAIN, when, HUM.attackTimeConstantS);

	fundamental.connect(envelope);
	chain(shimmer, shimmerLevel, envelope);
	envelope.connect(destination);
	fundamental.start(when);
	shimmer.start(when);

	return {
		release: releaser(envelope.gain, [fundamental, shimmer], Number.POSITIVE_INFINITY),
	};
}

/**
 * Plays the power-on sound at `when`: a sine thump sweeping from 95 to 40 Hz,
 * the low-passed relay click, then the degauss swell, a buzzing 50 Hz tone
 * that swells over 0.28 s, wobbles and fades out over about two seconds.
 */
export function playPowerOn(
	context: BaseAudioContextLike,
	destination: AudioNodeLike,
	when: number,
	relayBuffer: AudioBufferLike,
): void {
	const thump = context.createOscillator();
	thump.type = 'sine';
	thump.frequency.setValueAtTime(THUMP.startHz, when);
	thump.frequency.exponentialRampToValueAtTime(THUMP.endHz, when + THUMP.sweepS);
	const thumpEnvelope = createGain(context, 0);
	thumpEnvelope.gain.setValueAtTime(0, when);
	thumpEnvelope.gain.linearRampToValueAtTime(dbToGain(THUMP.peakDbfs), when + THUMP.attackS);
	thumpEnvelope.gain.setTargetAtTime(0, when + THUMP.attackS, THUMP.decayTimeConstantS);
	chain(thump, thumpEnvelope, destination);
	thump.start(when);
	thump.stop(when + THUMP.durationS);

	const relay = context.createBufferSource();
	relay.buffer = relayBuffer;
	chain(
		relay,
		createFilter(context, 'lowpass', RELAY_CLICK.lowpassHz, Math.SQRT1_2),
		createGain(context, dbToGain(RELAY_CLICK.peakDbfs)),
		destination,
	);
	relay.start(when);

	const start = when + DEGAUSS.delayS;
	const end = start + DEGAUSS.durationS;
	const amplitudes = Array.from(
		{ length: DEGAUSS.harmonicCount },
		(_, index) => 1 / (index + 1) ** DEGAUSS.harmonicRolloff,
	);
	const buzz = context.createOscillator();
	buzz.setPeriodicWave(harmonicSeries(context, amplitudes, true));
	buzz.frequency.setValueAtTime(DEGAUSS.startHz, start);
	buzz.frequency.linearRampToValueAtTime(DEGAUSS.endHz, start + DEGAUSS.glideS);

	const swell = createGain(context, 0);
	swell.gain.setValueAtTime(0, start);
	swell.gain.linearRampToValueAtTime(dbToGain(DEGAUSS.peakDbfs), start + DEGAUSS.swellS);
	swell.gain.setTargetAtTime(0, start + DEGAUSS.swellS, DEGAUSS.decayTimeConstantS);

	const wobble = createGain(context, 1 - DEGAUSS.wobbleDepth);
	const wobbleOscillator = context.createOscillator();
	wobbleOscillator.type = 'sine';
	wobbleOscillator.frequency.setValueAtTime(DEGAUSS.wobbleStartHz, start);
	wobbleOscillator.frequency.linearRampToValueAtTime(DEGAUSS.wobbleEndHz, end);
	const wobbleDepth = createGain(context, DEGAUSS.wobbleDepth);
	chain(wobbleOscillator, wobbleDepth);
	wobbleDepth.connect(wobble.gain);

	chain(
		buzz,
		createFilter(context, 'lowpass', DEGAUSS.lowpassHz, DEGAUSS.lowpassQ),
		swell,
		wobble,
		destination,
	);
	for (const source of [buzz, wobbleOscillator]) {
		source.start(start);
		source.stop(end);
	}
}

/**
 * Plays a burst of crackle from `when` for `durationS` seconds: the texture
 * loops from a random offset through a 700 Hz high-pass and a 5.5 kHz
 * low-pass, under a 6 ms attack and a 30 ms release.
 */
export function playCrackle(
	context: BaseAudioContextLike,
	destination: AudioNodeLike,
	buffer: AudioBufferLike,
	when: number,
	durationS: number,
	random: RandomSource,
): TimedVoice {
	const duration = Math.min(CRACKLE.maxDurationS, Math.max(CRACKLE.minDurationS, durationS));
	const end = when + duration;
	const peak = dbToGain(CRACKLE.peakDbfs);

	const source = context.createBufferSource();
	source.buffer = buffer;
	source.loop = true;
	const envelope = createGain(context, 0);
	envelope.gain.setValueAtTime(0, when);
	envelope.gain.linearRampToValueAtTime(peak, when + CRACKLE.attackS);
	envelope.gain.setValueAtTime(peak, end - CRACKLE.releaseS);
	envelope.gain.linearRampToValueAtTime(0, end);
	chain(
		source,
		createFilter(context, 'highpass', CRACKLE.highpassHz, Math.SQRT1_2),
		createFilter(context, 'lowpass', CRACKLE.lowpassHz, Math.SQRT1_2),
		envelope,
		destination,
	);
	source.start(when, random() * buffer.duration);
	source.stop(end);

	return { endTime: end, release: releaser(envelope.gain, [source], end) };
}

/**
 * Plays one typing tick at `when` into the master chain's tick input. The
 * playback rate (0.88 to 1.12) and the level (±1.5 dB) vary from tick to tick.
 */
export function playTick(
	context: BaseAudioContextLike,
	tickInput: AudioNodeLike,
	buffer: AudioBufferLike,
	when: number,
	random: RandomSource,
): void {
	const source = context.createBufferSource();
	source.buffer = buffer;
	source.playbackRate.value = randomBetween(random, TICK.playbackRateMin, TICK.playbackRateMax);
	const level = createGain(
		context,
		dbToGain(TICK.levelDbfs + randomBetween(random, -TICK.levelVariationDb, TICK.levelVariationDb)),
	);
	chain(source, level, tickInput);
	source.start(when);
}
