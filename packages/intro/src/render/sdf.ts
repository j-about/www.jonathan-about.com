/**
 * Signed distance field of a coverage mask, for glyphs that stay sharp at
 * any scale and draw their own glow.
 *
 * Distances are exact Euclidean distances computed with the separable
 * squared distance transform of Felzenszwalb and Huttenlocher (one pass per
 * column, then one per row), seeded with sub-pixel offsets from the
 * coverage of edge pixels. The output encodes the signed distance d (in
 * pixels, negative inside) as `1 - (d / radius + cutoff)`, clamped to
 * [0, 1] and stored as a byte: the glyph edge is at `1 - cutoff`.
 */

const INF = 1e20;

/** Byte value, as a fraction of 255, of the glyph edge in the output. */
export const SDF_EDGE = 0.75;
const CUTOFF = 1 - SDF_EDGE;

/** Scratch buffers of the one-dimensional transform, sized for the longest line. */
interface Scratch {
	readonly f: Float64Array;
	readonly z: Float64Array;
	readonly v: Uint32Array;
	readonly d: Float64Array;
}

function createScratch(size: number): Scratch {
	return {
		f: new Float64Array(size),
		z: new Float64Array(size + 1),
		v: new Uint32Array(size),
		d: new Float64Array(size),
	};
}

/** Squared distance transform of `length` samples of `grid`, starting at `offset` with `stride`. */
function transform1d(
	grid: Float64Array,
	offset: number,
	stride: number,
	length: number,
	scratch: Scratch,
): void {
	const { f, z, v, d } = scratch;
	for (let q = 0; q < length; q += 1) {
		f[q] = grid[offset + q * stride] ?? INF;
	}
	v[0] = 0;
	z[0] = -INF;
	z[1] = INF;
	let k = 0;
	for (let q = 1; q < length; q += 1) {
		const fq = f[q] ?? INF;
		let s = 0;
		do {
			const r = v[k] ?? 0;
			s = (fq - (f[r] ?? INF) + q * q - r * r) / (2 * (q - r));
			if (s <= (z[k] ?? -INF)) {
				k -= 1;
				continue;
			}
			break;
		} while (k >= 0);
		k += 1;
		v[k] = q;
		z[k] = s;
		z[k + 1] = INF;
	}
	k = 0;
	for (let q = 0; q < length; q += 1) {
		while ((z[k + 1] ?? INF) < q) {
			k += 1;
		}
		const r = v[k] ?? 0;
		d[q] = (q - r) * (q - r) + (f[r] ?? INF);
	}
	for (let q = 0; q < length; q += 1) {
		grid[offset + q * stride] = d[q] ?? INF;
	}
}

function transform2d(grid: Float64Array, width: number, height: number, scratch: Scratch): void {
	for (let x = 0; x < width; x += 1) {
		transform1d(grid, x, width, height, scratch);
	}
	for (let y = 0; y < height; y += 1) {
		transform1d(grid, y * width, 1, width, scratch);
	}
}

/**
 * Computes the distance field of a coverage mask (0 to 255, row-major).
 *
 * @param radius Distance, in pixels, that the output range spans.
 */
export function computeSdf(
	coverage: Uint8Array | Uint8ClampedArray,
	width: number,
	height: number,
	radius: number,
): Uint8Array {
	const size = width * height;
	if (coverage.length < size) {
		throw new RangeError(`Coverage has ${coverage.length} values, ${size} expected.`);
	}
	const outer = new Float64Array(size);
	const inner = new Float64Array(size);
	for (let index = 0; index < size; index += 1) {
		const alpha = (coverage[index] ?? 0) / 255;
		if (alpha >= 1) {
			outer[index] = 0;
			inner[index] = INF;
		} else if (alpha <= 0) {
			outer[index] = INF;
			inner[index] = 0;
		} else {
			const toEdge = 0.5 - alpha;
			outer[index] = toEdge > 0 ? toEdge * toEdge : 0;
			inner[index] = toEdge < 0 ? toEdge * toEdge : 0;
		}
	}
	const scratch = createScratch(Math.max(width, height));
	transform2d(outer, width, height, scratch);
	transform2d(inner, width, height, scratch);
	const output = new Uint8Array(size);
	for (let index = 0; index < size; index += 1) {
		const distance = Math.sqrt(outer[index] ?? INF) - Math.sqrt(inner[index] ?? INF);
		const value = 1 - (distance / radius + CUTOFF);
		output[index] = Math.round(255 * Math.min(1, Math.max(0, value)));
	}
	return output;
}
