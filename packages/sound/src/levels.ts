/**
 * Level arithmetic: decibel conversions, the RMS of a sum of harmonics and the
 * transfer curve of the master limiter.
 */

/** Converts decibels relative to full scale into a linear amplitude factor. */
export function dbToGain(decibels: number): number {
	return 10 ** (decibels / 20);
}

/** Converts a linear amplitude factor into decibels; zero maps to negative infinity. */
export function gainToDb(gain: number): number {
	return 20 * Math.log10(gain);
}

/** RMS value of a sum of sine partials with distinct frequencies and the given peak amplitudes. */
export function partialsRms(amplitudes: readonly number[]): number {
	const sumOfSquares = amplitudes.reduce((total, amplitude) => total + amplitude * amplitude, 0);
	return Math.sqrt(sumOfSquares / 2);
}

/** Static transfer function of the limiter for one sample. */
export function softLimit(sample: number, knee: number, ceiling: number): number {
	const magnitude = Math.abs(sample);
	if (magnitude <= knee) {
		return sample;
	}
	const range = ceiling - knee;
	return Math.sign(sample) * (knee + range * Math.tanh((magnitude - knee) / range));
}

/**
 * Curve of a memoryless soft limiter for a WaveShaperNode.
 *
 * The curve is the identity up to the knee, so quieter signals pass
 * unchanged, then bends smoothly (slope 1 at the knee, tanh above it) towards
 * the ceiling, which no output sample can exceed. The WaveShaperNode spreads
 * the points evenly over [-1, 1] and interpolates linearly between them; an
 * odd length puts a point exactly at zero.
 *
 * @param kneeDbfs Level up to which the curve is the identity.
 * @param ceilingDbfs Level the output approaches and never exceeds; above the knee.
 * @param length Number of points; odd, at least 3.
 */
export function softLimiterCurve(
	kneeDbfs: number,
	ceilingDbfs: number,
	length: number,
): Float32Array<ArrayBuffer> {
	if (!Number.isInteger(length) || length < 3 || length % 2 === 0) {
		throw new RangeError(
			`The limiter curve needs an odd length of at least 3, received ${length}.`,
		);
	}
	if (!(kneeDbfs < ceilingDbfs)) {
		throw new RangeError('The limiter knee must be below its ceiling.');
	}
	const knee = dbToGain(kneeDbfs);
	const ceiling = dbToGain(ceilingDbfs);
	const curve = new Float32Array(length);
	for (let index = 0; index < length; index += 1) {
		curve[index] = softLimit((2 * index) / (length - 1) - 1, knee, ceiling);
	}
	return curve;
}
