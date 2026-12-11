/**
 * Minimal typed fake of the Web Audio API for unit tests.
 *
 * It implements the structural interfaces of src/web-audio.ts, records every
 * node, connection, scheduled start and stop, and evaluates AudioParam
 * automation (set, linear and exponential ramps, set-target curves), so that
 * tests can ask what a parameter's value is at a given context time.
 */
import type {
	AudioBufferLike,
	AudioBufferSourceNodeLike,
	AudioContextLike,
	AudioNodeLike,
	AudioParamLike,
	BiquadFilterNodeLike,
	GainNodeLike,
	OscillatorNodeLike,
	WaveShaperNodeLike,
} from '../src/web-audio.ts';

type AutomationEvent =
	| { readonly kind: 'set'; readonly value: number; readonly time: number }
	| { readonly kind: 'linear'; readonly value: number; readonly time: number }
	| { readonly kind: 'exponential'; readonly value: number; readonly time: number }
	| {
			readonly kind: 'target';
			readonly value: number;
			readonly time: number;
			readonly timeConstant: number;
	  };

export class FakeAudioParam implements AudioParamLike {
	readonly #context: FakeAudioContext;
	readonly #defaultValue: number;
	#events: AutomationEvent[] = [];

	constructor(context: FakeAudioContext, defaultValue: number) {
		this.#context = context;
		this.#defaultValue = defaultValue;
	}

	/** Scheduled events, in the order they apply. */
	get events(): readonly AutomationEvent[] {
		return this.#sorted();
	}

	get value(): number {
		return this.valueAt(this.#context.currentTime);
	}

	set value(value: number) {
		this.setValueAtTime(value, this.#context.currentTime);
	}

	setValueAtTime(value: number, startTime: number): this {
		this.#events.push({ kind: 'set', value, time: startTime });
		return this;
	}

	linearRampToValueAtTime(value: number, endTime: number): this {
		this.#events.push({ kind: 'linear', value, time: endTime });
		return this;
	}

	exponentialRampToValueAtTime(value: number, endTime: number): this {
		if (value === 0) {
			throw new RangeError('An exponential ramp cannot reach zero.');
		}
		this.#events.push({ kind: 'exponential', value, time: endTime });
		return this;
	}

	setTargetAtTime(target: number, startTime: number, timeConstant: number): this {
		if (timeConstant <= 0) {
			throw new RangeError('The time constant must be positive.');
		}
		this.#events.push({ kind: 'target', value: target, time: startTime, timeConstant });
		return this;
	}

	cancelScheduledValues(cancelTime: number): this {
		this.#events = this.#events.filter((event) => event.time < cancelTime);
		return this;
	}

	/** Value of the parameter at `time`, following the Web Audio automation rules. */
	valueAt(time: number): number {
		let segmentStart = 0;
		let segmentValue = this.#defaultValue;
		let target: { readonly value: number; readonly timeConstant: number } | null = null;
		const evaluate = (at: number): number =>
			target === null
				? segmentValue
				: target.value +
					(segmentValue - target.value) * Math.exp(-(at - segmentStart) / target.timeConstant);

		for (const event of this.#sorted()) {
			if (event.kind === 'linear' || event.kind === 'exponential') {
				const startValue = evaluate(segmentStart);
				if (time < event.time) {
					const progress = Math.max(0, (time - segmentStart) / (event.time - segmentStart));
					return event.kind === 'linear'
						? startValue + (event.value - startValue) * progress
						: startValue * (event.value / startValue) ** progress;
				}
				segmentStart = event.time;
				segmentValue = event.value;
				target = null;
				continue;
			}
			if (time < event.time) {
				return evaluate(time);
			}
			if (event.kind === 'set') {
				segmentValue = event.value;
				target = null;
			} else {
				segmentValue = evaluate(event.time);
				target = { value: event.value, timeConstant: event.timeConstant };
			}
			segmentStart = event.time;
		}
		return evaluate(time);
	}

	#sorted(): AutomationEvent[] {
		return this.#events
			.map((event, index) => ({ event, index }))
			.sort((a, b) => a.event.time - b.event.time || a.index - b.index)
			.map(({ event }) => event);
	}
}

export class FakeAudioNode implements AudioNodeLike {
	readonly context: FakeAudioContext;
	readonly kind: string;
	readonly outputs: (FakeAudioNode | FakeAudioParam)[] = [];
	readonly inputs: FakeAudioNode[] = [];

	constructor(context: FakeAudioContext, kind: string) {
		this.context = context;
		this.kind = kind;
		context.nodes.push(this);
	}

	connect(destination: AudioNodeLike | AudioParamLike): unknown {
		if (destination instanceof FakeAudioNode) {
			this.outputs.push(destination);
			destination.inputs.push(this);
			return destination;
		}
		if (destination instanceof FakeAudioParam) {
			this.outputs.push(destination);
			return undefined;
		}
		throw new TypeError('A fake node can only connect to fake nodes and parameters.');
	}

	disconnect(): void {
		for (const output of this.outputs) {
			if (output instanceof FakeAudioNode) {
				output.inputs.splice(output.inputs.indexOf(this), 1);
			}
		}
		this.outputs.length = 0;
	}
}

export class FakeGainNode extends FakeAudioNode implements GainNodeLike {
	readonly gain: FakeAudioParam;

	constructor(context: FakeAudioContext) {
		super(context, 'gain');
		this.gain = new FakeAudioParam(context, 1);
	}
}

export class FakeBiquadFilterNode extends FakeAudioNode implements BiquadFilterNodeLike {
	type: BiquadFilterType = 'lowpass';
	readonly frequency: FakeAudioParam;
	readonly Q: FakeAudioParam;

	constructor(context: FakeAudioContext) {
		super(context, 'biquad');
		this.frequency = new FakeAudioParam(context, 350);
		this.Q = new FakeAudioParam(context, 1);
	}
}

export class FakeWaveShaperNode extends FakeAudioNode implements WaveShaperNodeLike {
	#curve: Float32Array | null = null;
	oversample: OverSampleType = 'none';

	constructor(context: FakeAudioContext) {
		super(context, 'wave-shaper');
	}

	get curve(): Float32Array | null {
		return this.#curve;
	}

	/** Keeps a copy of the curve, as the Web Audio API does. */
	set curve(curve: Float32Array | null) {
		if (curve !== null && curve.length < 2) {
			throw new Error('InvalidStateError: a curve needs at least two points.');
		}
		this.#curve = curve === null ? null : curve.slice();
	}

	/** Output for one input sample, with the linear interpolation of the Web Audio API. */
	shape(sample: number): number {
		const curve = this.#curve;
		if (curve === null) {
			return sample;
		}
		const position = ((curve.length - 1) / 2) * (sample + 1);
		if (position < 0) {
			return curve[0] ?? 0;
		}
		if (position >= curve.length - 1) {
			return curve[curve.length - 1] ?? 0;
		}
		const index = Math.floor(position);
		const fraction = position - index;
		return (1 - fraction) * (curve[index] ?? 0) + fraction * (curve[index + 1] ?? 0);
	}
}

abstract class FakeScheduledSourceNode extends FakeAudioNode {
	startTime: number | null = null;
	stopTime: number | null = null;

	start(when = 0): void {
		if (this.startTime !== null) {
			throw new Error('InvalidStateError: start() can only be called once.');
		}
		this.startTime = when;
	}

	stop(when = 0): void {
		if (this.startTime === null) {
			throw new Error('InvalidStateError: stop() called before start().');
		}
		this.stopTime = when;
	}

	/** Whether the source produces sound at `time`. */
	playingAt(time: number): boolean {
		return (
			this.startTime !== null &&
			this.startTime <= time + 1e-9 &&
			(this.stopTime === null || time < this.stopTime)
		);
	}
}

export class FakeOscillatorNode extends FakeScheduledSourceNode implements OscillatorNodeLike {
	type: OscillatorType = 'sine';
	readonly frequency: FakeAudioParam;
	readonly detune: FakeAudioParam;
	periodicWave: PeriodicWave | null = null;

	constructor(context: FakeAudioContext) {
		super(context, 'oscillator');
		this.frequency = new FakeAudioParam(context, 440);
		this.detune = new FakeAudioParam(context, 0);
	}

	setPeriodicWave(periodicWave: PeriodicWave): void {
		this.periodicWave = periodicWave;
		this.type = 'custom';
	}
}

export class FakeAudioBuffer implements AudioBufferLike {
	readonly length: number;
	readonly sampleRate: number;
	readonly numberOfChannels: number;
	readonly #channels: Float32Array[];

	constructor(numberOfChannels: number, length: number, sampleRate: number) {
		if (length < 1 || numberOfChannels < 1) {
			throw new Error('NotSupportedError: empty buffer.');
		}
		this.length = length;
		this.sampleRate = sampleRate;
		this.numberOfChannels = numberOfChannels;
		this.#channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
	}

	get duration(): number {
		return this.length / this.sampleRate;
	}

	getChannelData(channel: number): Float32Array {
		const data = this.#channels[channel];
		if (data === undefined) {
			throw new Error(`IndexSizeError: no channel ${channel}.`);
		}
		return data;
	}
}

export class FakeAudioBufferSourceNode
	extends FakeScheduledSourceNode
	implements AudioBufferSourceNodeLike
{
	buffer: AudioBufferLike | null = null;
	loop = false;
	offset = 0;
	readonly playbackRate: FakeAudioParam;

	constructor(context: FakeAudioContext) {
		super(context, 'buffer-source');
		this.playbackRate = new FakeAudioParam(context, 1);
	}

	override start(when = 0, offset = 0): void {
		super.start(when);
		this.offset = offset;
	}
}

export interface FakePeriodicWave {
	readonly real: Float32Array;
	readonly imag: Float32Array;
	readonly disableNormalization: boolean;
}

/**
 * How the fake answers `resume()`: it starts the context, rejects, or leaves
 * the promise pending, as a browser does when its autoplay policy refuses to
 * start the context, until the context starts (`start`).
 */
export type ResumeBehaviour = 'resolve' | 'reject' | 'pending';

export class FakeAudioContext implements AudioContextLike {
	currentTime = 0;
	readonly sampleRate: number;
	state: AudioContextState = 'suspended';
	resumeBehaviour: ResumeBehaviour = 'resolve';
	resumeCalls = 0;
	suspendCalls = 0;
	readonly nodes: FakeAudioNode[] = [];
	readonly buffers: FakeAudioBuffer[] = [];
	readonly periodicWaves = new Map<PeriodicWave, FakePeriodicWave>();
	readonly destination: FakeAudioNode;
	/** Resolutions of the `resume()` calls left pending. */
	readonly #pendingResumes: (() => void)[] = [];

	constructor(sampleRate = 48000) {
		this.sampleRate = sampleRate;
		this.destination = new FakeAudioNode(this, 'destination');
	}

	/** Moves the audio clock forward. */
	advance(seconds: number): void {
		this.currentTime += seconds;
	}

	resume(): Promise<void> {
		this.resumeCalls += 1;
		switch (this.resumeBehaviour) {
			case 'resolve':
				return Promise.resolve().then(() => {
					this.start();
				});
			case 'reject':
				return Promise.reject(new Error('NotAllowedError: resume refused.'));
			case 'pending':
				return new Promise<void>((resolve) => {
					this.#pendingResumes.push(resolve);
				});
		}
	}

	/** Starts the context: it runs, and every `resume()` left pending resolves. */
	start(): void {
		this.state = 'running';
		for (const resolve of this.#pendingResumes.splice(0)) {
			resolve();
		}
	}

	suspend(): Promise<void> {
		this.suspendCalls += 1;
		return Promise.resolve().then(() => {
			this.state = 'suspended';
		});
	}

	createGain(): FakeGainNode {
		return new FakeGainNode(this);
	}

	createOscillator(): FakeOscillatorNode {
		return new FakeOscillatorNode(this);
	}

	createBiquadFilter(): FakeBiquadFilterNode {
		return new FakeBiquadFilterNode(this);
	}

	createWaveShaper(): FakeWaveShaperNode {
		return new FakeWaveShaperNode(this);
	}

	createBufferSource(): FakeAudioBufferSourceNode {
		return new FakeAudioBufferSourceNode(this);
	}

	createBuffer(numberOfChannels: number, length: number, sampleRate: number): FakeAudioBuffer {
		const buffer = new FakeAudioBuffer(numberOfChannels, length, sampleRate);
		this.buffers.push(buffer);
		return buffer;
	}

	createPeriodicWave(
		real: Float32Array,
		imag: Float32Array,
		constraints?: PeriodicWaveConstraints,
	): PeriodicWave {
		const wave: PeriodicWave = {};
		this.periodicWaves.set(wave, {
			real: real.slice(),
			imag: imag.slice(),
			disableNormalization: constraints?.disableNormalization ?? false,
		});
		return wave;
	}

	/** Nodes of one class, in creation order. */
	nodesOf<T extends FakeAudioNode>(type: abstract new (...args: never[]) => T): T[] {
		return this.nodes.filter((node): node is T => node instanceof type);
	}
}
