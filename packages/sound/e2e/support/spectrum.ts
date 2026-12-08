/**
 * Spectral and level measurements of rendered audio: a Hann-windowed radix-2
 * FFT and helpers that sum its power over frequency bands.
 */

export interface Spectrum {
	/** Width of one frequency bin, in hertz. */
	readonly binHz: number;
	/** Power of each bin from 0 Hz to the Nyquist frequency. */
	readonly power: Float64Array;
}

function read(values: ArrayLike<number>, index: number): number {
	return values[index] ?? 0;
}

/**
 * Power spectrum of `samples` under a Hann window.
 *
 * @throws {RangeError} when the number of samples is not a power of two.
 */
export function powerSpectrum(samples: ArrayLike<number>, sampleRate: number): Spectrum {
	const size = samples.length;
	if (size < 2 || (size & (size - 1)) !== 0) {
		throw new RangeError(`The number of samples must be a power of two, received ${size}.`);
	}
	const real = new Float64Array(size);
	const imaginary = new Float64Array(size);
	for (let index = 0; index < size; index += 1) {
		const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / (size - 1));
		real[index] = read(samples, index) * window;
	}

	for (let index = 1, reversed = 0; index < size; index += 1) {
		let bit = size >> 1;
		while ((reversed & bit) !== 0) {
			reversed ^= bit;
			bit >>= 1;
		}
		reversed ^= bit;
		if (index < reversed) {
			const swapReal = read(real, index);
			real[index] = read(real, reversed);
			real[reversed] = swapReal;
		}
	}

	for (let length = 2; length <= size; length <<= 1) {
		const half = length >> 1;
		const step = (-2 * Math.PI) / length;
		for (let offset = 0; offset < half; offset += 1) {
			const cos = Math.cos(step * offset);
			const sin = Math.sin(step * offset);
			for (let start = 0; start < size; start += length) {
				const even = start + offset;
				const odd = even + half;
				const oddReal = read(real, odd) * cos - read(imaginary, odd) * sin;
				const oddImaginary = read(real, odd) * sin + read(imaginary, odd) * cos;
				real[odd] = read(real, even) - oddReal;
				imaginary[odd] = read(imaginary, even) - oddImaginary;
				real[even] = read(real, even) + oddReal;
				imaginary[even] = read(imaginary, even) + oddImaginary;
			}
		}
	}

	const power = new Float64Array(size / 2 + 1);
	for (let bin = 0; bin < power.length; bin += 1) {
		power[bin] = read(real, bin) ** 2 + read(imaginary, bin) ** 2;
	}
	return { binHz: sampleRate / size, power };
}

/** Total power of the bins whose centre lies in [lowHz, highHz]. */
export function bandPower(spectrum: Spectrum, lowHz: number, highHz: number): number {
	const first = Math.max(0, Math.ceil(lowHz / spectrum.binHz));
	const last = Math.min(spectrum.power.length - 1, Math.floor(highHz / spectrum.binHz));
	let total = 0;
	for (let bin = first; bin <= last; bin += 1) {
		total += read(spectrum.power, bin);
	}
	return total;
}

/** Total power of every bin. */
export function totalPower(spectrum: Spectrum): number {
	return bandPower(spectrum, 0, Number.POSITIVE_INFINITY);
}

/** Centre frequency of the strongest bin. */
export function peakFrequency(spectrum: Spectrum): number {
	let strongest = 0;
	for (let bin = 1; bin < spectrum.power.length; bin += 1) {
		if (read(spectrum.power, bin) > read(spectrum.power, strongest)) {
			strongest = bin;
		}
	}
	return strongest * spectrum.binHz;
}

/** RMS level of the samples in dBFS. */
export function rmsDbfs(samples: ArrayLike<number>): number {
	let sum = 0;
	for (let index = 0; index < samples.length; index += 1) {
		sum += read(samples, index) ** 2;
	}
	return 10 * Math.log10(sum / samples.length);
}

/** Peak level of the samples in dBFS. */
export function peakDbfs(samples: ArrayLike<number>): number {
	let peak = 0;
	for (let index = 0; index < samples.length; index += 1) {
		peak = Math.max(peak, Math.abs(read(samples, index)));
	}
	return 20 * Math.log10(peak);
}
