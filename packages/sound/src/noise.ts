/**
 * Generation of the noise material played by the crackle, the ticks and the
 * relay click. The sample generators are pure functions of a random source;
 * the buffer helpers copy their output into AudioBuffers once, so that each
 * burst only creates a lightweight source node that reuses them.
 */
import { CRACKLE, RELAY_CLICK, TICK } from './design.ts';
import { type RandomSource, randomBetween } from './random.ts';
import type { AudioBufferLike, BaseAudioContextLike } from './web-audio.ts';

/** Non-empty list, so that a random choice always has an element. */
export type NonEmptyList<T> = readonly [T, ...T[]];

/** Crackle textures and tick variants, generated once per audio context. */
export interface TextureBuffers {
	readonly crackle: NonEmptyList<AudioBufferLike>;
	readonly ticks: NonEmptyList<AudioBufferLike>;
}

/** Scales the samples in place so that the largest absolute sample is 1. */
export function normalizePeak(samples: Float32Array): void {
	let peak = 0;
	for (const sample of samples) {
		peak = Math.max(peak, Math.abs(sample));
	}
	if (peak === 0) {
		return;
	}
	const scale = 1 / peak;
	for (let index = 0; index < samples.length; index += 1) {
		samples[index] = (samples[index] ?? 0) * scale;
	}
}

/**
 * Crackle texture: a faint white hiss with sparse pops. Each pop is a
 * one-sided impulse mixed with a little noise, decaying exponentially within
 * 0.2 to 2 ms; most pops are small and a few are loud. Peak-normalised to 1.
 */
export function renderCrackle(
	length: number,
	sampleRate: number,
	random: RandomSource,
): Float32Array<ArrayBuffer> {
	const samples = new Float32Array(length);
	for (let index = 0; index < length; index += 1) {
		samples[index] = CRACKLE.hissLevel * (2 * random() - 1);
	}
	const popCount = Math.round((CRACKLE.popsPerSecond * length) / sampleRate);
	for (let pop = 0; pop < popCount; pop += 1) {
		const start = Math.floor(random() * length);
		const amplitude = 0.15 + 0.85 * random() ** 3;
		const polarity = random() < 0.5 ? -1 : 1;
		const decaySamples =
			randomBetween(random, CRACKLE.popDecayMinS, CRACKLE.popDecayMaxS) * sampleRate;
		const span = Math.min(length - start, Math.ceil(decaySamples * 6));
		for (let offset = 0; offset < span; offset += 1) {
			const envelope = amplitude * Math.exp(-offset / decaySamples);
			const index = start + offset;
			samples[index] =
				(samples[index] ?? 0) + envelope * (0.6 * polarity + 0.4 * (2 * random() - 1));
		}
	}
	normalizePeak(samples);
	return samples;
}

/**
 * Click: white noise under a 0.2 ms linear attack and an exponential decay
 * with the given time constant. Peak-normalised to 1.
 */
export function renderClick(
	length: number,
	sampleRate: number,
	random: RandomSource,
	decayS: number,
): Float32Array<ArrayBuffer> {
	const samples = new Float32Array(length);
	const attackSamples = Math.max(1, Math.round(TICK.attackS * sampleRate));
	const decaySamples = Math.max(1, decayS * sampleRate);
	for (let index = 0; index < length; index += 1) {
		const envelope =
			index < attackSamples
				? index / attackSamples
				: Math.exp(-(index - attackSamples) / decaySamples);
		samples[index] = envelope * (2 * random() - 1);
	}
	normalizePeak(samples);
	return samples;
}

/** Creates a mono AudioBuffer at the context's sample rate holding the samples. */
export function toAudioBuffer(
	context: BaseAudioContextLike,
	samples: Float32Array,
): AudioBufferLike {
	const buffer = context.createBuffer(1, Math.max(1, samples.length), context.sampleRate);
	buffer.getChannelData(0).set(samples);
	return buffer;
}

function lengthOf(context: BaseAudioContextLike, seconds: number): number {
	return Math.max(1, Math.round(seconds * context.sampleRate));
}

function generate<T>(count: number, create: () => T): NonEmptyList<T> {
	const first = create();
	const rest: T[] = [];
	for (let index = 1; index < count; index += 1) {
		rest.push(create());
	}
	return [first, ...rest];
}

/** Generates the crackle textures and the tick variants. */
export function createTextureBuffers(
	context: BaseAudioContextLike,
	random: RandomSource,
): TextureBuffers {
	const crackleLength = lengthOf(context, CRACKLE.bufferLengthS);
	const tickLength = lengthOf(context, TICK.bufferLengthS);
	return {
		crackle: generate(CRACKLE.bufferCount, () =>
			toAudioBuffer(context, renderCrackle(crackleLength, context.sampleRate, random)),
		),
		ticks: generate(TICK.bufferCount, () =>
			toAudioBuffer(
				context,
				renderClick(
					tickLength,
					context.sampleRate,
					random,
					randomBetween(random, TICK.decayMinS, TICK.decayMaxS),
				),
			),
		),
	};
}

/** Generates the relay click heard with the power-on thump. */
export function createRelayBuffer(
	context: BaseAudioContextLike,
	random: RandomSource,
): AudioBufferLike {
	return toAudioBuffer(
		context,
		renderClick(
			lengthOf(context, RELAY_CLICK.lengthS),
			context.sampleRate,
			random,
			RELAY_CLICK.decayS,
		),
	);
}
