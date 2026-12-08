/**
 * Sound design parameters: frequencies, levels, envelopes and limits of every
 * voice. Levels are in dBFS at the output of the engine; times in seconds.
 * docs/sound.md explains how these values form the signal graph.
 */

/** Master chain: master gain, safety limiter and the on/off gain in front of the destination. */
export const MASTER = {
	/** Gain applied to the sum of the voices. */
	levelDb: 0,
	/** The limiter passes signals up to this level unchanged. */
	limiterKneeDbfs: -6,
	/** No output sample of the limiter exceeds this level. */
	limiterCeilingDbfs: -1,
	/** Number of points of the limiter curve. */
	limiterCurveLength: 4097,
	/** Time constant of the fade to silence when sound is switched off or the tab is hidden. */
	muteTimeConstantS: 0.015,
	/** Time constant of the fade back in. */
	unmuteTimeConstantS: 0.05,
	/** Delay between the start of the fade to silence and the suspension of the context. */
	suspendDelayMs: 150,
} as const;

/** Continuous mains hum: a 50 Hz fundamental with soft harmonics and a slow shimmer. */
export const HUM = {
	fundamentalHz: 50,
	/** Peak amplitudes of harmonics 1 to 6 (50 to 300 Hz), relative to the fundamental. */
	harmonics: [1, 0.5, 0.28, 0.14, 0.07, 0.035],
	/** A sine just above the second harmonic beats with it at 0.4 Hz. */
	shimmerHz: 100.4,
	shimmerAmplitude: 0.12,
	/** RMS level of the steady hum. */
	levelDbfs: -30,
	attackTimeConstantS: 0.6,
	releaseTimeConstantS: 0.25,
} as const;

/** Low "thunk" of the tube powering on: a sine sweeping down. */
export const THUMP = {
	startHz: 95,
	endHz: 40,
	sweepS: 0.15,
	peakDbfs: -14,
	attackS: 0.004,
	decayTimeConstantS: 0.075,
	durationS: 0.8,
} as const;

/** Mechanical click of the power relay, heard with the thump. */
export const RELAY_CLICK = {
	lengthS: 0.04,
	decayS: 0.004,
	lowpassHz: 1200,
	peakDbfs: -24,
} as const;

/** Degauss swell: a buzzing 50 Hz tone that swells, wobbles and fades after the thump. */
export const DEGAUSS = {
	delayS: 0.06,
	startHz: 51.5,
	endHz: 50,
	glideS: 1.2,
	harmonicCount: 12,
	/** Harmonic k has amplitude 1 / k^rolloff before the low-pass filter. */
	harmonicRolloff: 1.3,
	lowpassHz: 650,
	lowpassQ: 1.1,
	peakDbfs: -24,
	swellS: 0.28,
	decayTimeConstantS: 0.32,
	wobbleStartHz: 9,
	wobbleEndHz: 5,
	/** Depth of the amplitude wobble around a mean gain of `1 - wobbleDepth`. */
	wobbleDepth: 0.25,
	durationS: 2.4,
} as const;

/** Static crackle: looping noise textures of sparse pops over a faint hiss. */
export const CRACKLE = {
	bufferCount: 3,
	bufferLengthS: 1,
	popsPerSecond: 90,
	hissLevel: 0.04,
	popDecayMinS: 0.0002,
	popDecayMaxS: 0.002,
	highpassHz: 700,
	lowpassHz: 5500,
	peakDbfs: -22,
	attackS: 0.006,
	releaseS: 0.03,
	minDurationS: 0.04,
	maxDurationS: 20,
	/** Further crackle requests are ignored while this many bursts play. */
	maxVoices: 3,
} as const;

/** Typing ticks: short noise clicks through a shared band-pass filter. */
export const TICK = {
	bufferCount: 6,
	bufferLengthS: 0.012,
	attackS: 0.0002,
	decayMinS: 0.0005,
	decayMaxS: 0.0011,
	bandpassHz: 3000,
	bandpassQ: 0.8,
	lowpassHz: 6000,
	levelDbfs: -26,
	levelVariationDb: 1.5,
	playbackRateMin: 0.88,
	playbackRateMax: 1.12,
	/** Ticks closer than this to the previous one are dropped (at most 25 ticks per second). */
	minIntervalS: 0.04,
} as const;
