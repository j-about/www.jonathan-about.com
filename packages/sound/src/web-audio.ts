/**
 * Structural subset of the Web Audio API used by the sound engine.
 *
 * The browser's `AudioContext` and `OfflineAudioContext` satisfy these
 * interfaces as they are, so production code passes real contexts while unit
 * tests pass a small typed fake that implements only what is listed here.
 * Methods are declared with method syntax so that the DOM overloads (for
 * example the two forms of `AudioNode.connect`) remain assignable.
 */

/** Subset of `AudioParam`. */
export interface AudioParamLike {
	value: number;
	setValueAtTime(value: number, startTime: number): unknown;
	linearRampToValueAtTime(value: number, endTime: number): unknown;
	exponentialRampToValueAtTime(value: number, endTime: number): unknown;
	setTargetAtTime(target: number, startTime: number, timeConstant: number): unknown;
	cancelScheduledValues(cancelTime: number): unknown;
}

/** Subset of `AudioNode`. */
export interface AudioNodeLike {
	connect(destination: AudioNodeLike | AudioParamLike): unknown;
	disconnect(): void;
}

/** Subset of `AudioScheduledSourceNode`. */
export interface AudioScheduledSourceNodeLike extends AudioNodeLike {
	start(when?: number): void;
	stop(when?: number): void;
}

export interface GainNodeLike extends AudioNodeLike {
	readonly gain: AudioParamLike;
}

export interface OscillatorNodeLike extends AudioScheduledSourceNodeLike {
	type: OscillatorType;
	readonly frequency: AudioParamLike;
	readonly detune: AudioParamLike;
	setPeriodicWave(periodicWave: PeriodicWave): void;
}

export interface BiquadFilterNodeLike extends AudioNodeLike {
	type: BiquadFilterType;
	readonly frequency: AudioParamLike;
	readonly Q: AudioParamLike;
}

export interface WaveShaperNodeLike extends AudioNodeLike {
	curve: Float32Array | null;
	oversample: OverSampleType;
}

/** Subset of `AudioBuffer`. */
export interface AudioBufferLike {
	readonly length: number;
	readonly duration: number;
	readonly sampleRate: number;
	readonly numberOfChannels: number;
	getChannelData(channel: number): Float32Array;
}

export interface AudioBufferSourceNodeLike extends AudioNodeLike {
	buffer: AudioBufferLike | null;
	loop: boolean;
	readonly playbackRate: AudioParamLike;
	start(when?: number, offset?: number, duration?: number): void;
	stop(when?: number): void;
}

/** Subset of `BaseAudioContext`, shared by real-time and offline contexts. */
export interface BaseAudioContextLike {
	readonly currentTime: number;
	readonly sampleRate: number;
	readonly destination: AudioNodeLike;
	createGain(): GainNodeLike;
	createOscillator(): OscillatorNodeLike;
	createBiquadFilter(): BiquadFilterNodeLike;
	createWaveShaper(): WaveShaperNodeLike;
	createBufferSource(): AudioBufferSourceNodeLike;
	createBuffer(numberOfChannels: number, length: number, sampleRate: number): AudioBufferLike;
	createPeriodicWave(
		real: Float32Array,
		imag: Float32Array,
		constraints?: PeriodicWaveConstraints,
	): PeriodicWave;
}

/** Subset of `AudioContext`: a real-time context that can be resumed and suspended. */
export interface AudioContextLike extends BaseAudioContextLike {
	readonly state: AudioContextState;
	resume(): Promise<void>;
	suspend(): Promise<void>;
}

/** Creates the real-time context; called once, from `unlock()` or `setEnabled(true)`. */
export type AudioContextFactory = () => AudioContextLike;
