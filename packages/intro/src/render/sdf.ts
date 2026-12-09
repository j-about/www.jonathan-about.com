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
 *
 * Only the part of the cell whose output can differ from 0 is transformed.
 * A pixel more than `ceil(SDF_EDGE × radius)` pixels away from the bounding
 * box of the ink lies beyond the encoded range, so its byte is 0; the
 * distance to the ink (outer field) is transformed in the bounding box grown
 * by that margin, and the distance to the background (inner field), which is
 * 0 outside the ink, in the bounding box grown by one pixel. Lines that hold
 * a single value (infinite outside the ink, 0 in the background) are left as
 * they are, since the transform maps a constant line to itself. Positions in
 * the arithmetic are cell coordinates, and the lines of each window start
 * and end with samples that cannot change the lower envelope inside it, so
 * every byte equals the one the transform of the whole cell gives.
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

/** Half-open range of cell columns and rows. */
interface Box {
	readonly x0: number;
	readonly x1: number;
	readonly y0: number;
	readonly y1: number;
}

/**
 * Squared distance transform of `length` samples of `grid`, starting at
 * `offset` with `stride`. `origin` is the cell coordinate of the first
 * sample, used in every intersection and lookup.
 */
function transform1d(
	grid: Float64Array,
	offset: number,
	stride: number,
	length: number,
	origin: number,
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
		const position = origin + q;
		let s = 0;
		do {
			const r = v[k] ?? 0;
			const rPosition = origin + r;
			s =
				(fq - (f[r] ?? INF) + position * position - rPosition * rPosition) /
				(2 * (position - rPosition));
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
		while ((z[k + 1] ?? INF) < origin + q) {
			k += 1;
		}
		const r = v[k] ?? 0;
		d[q] = (q - r) * (q - r) + (f[r] ?? INF);
	}
	for (let q = 0; q < length; q += 1) {
		grid[offset + q * stride] = d[q] ?? INF;
	}
}

/**
 * Transforms `grid`, which covers `area` row by row, along the columns of
 * `columns` and then along the rows of `rows`.
 */
function transform2d(
	grid: Float64Array,
	area: Box,
	columns: Box,
	rows: Box,
	scratch: Scratch,
): void {
	const width = area.x1 - area.x0;
	for (let x = columns.x0; x < columns.x1; x += 1) {
		const offset = (columns.y0 - area.y0) * width + (x - area.x0);
		transform1d(grid, offset, width, columns.y1 - columns.y0, columns.y0, scratch);
	}
	for (let y = rows.y0; y < rows.y1; y += 1) {
		const offset = (y - area.y0) * width + (rows.x0 - area.x0);
		transform1d(grid, offset, 1, rows.x1 - rows.x0, rows.x0, scratch);
	}
}

/** Bounding box of the pixels with some coverage, or `null` when there are none. */
function inkBounds(
	coverage: Uint8Array | Uint8ClampedArray,
	width: number,
	height: number,
): Box | null {
	let x0 = width;
	let x1 = 0;
	let y0 = height;
	let y1 = 0;
	for (let y = 0; y < height; y += 1) {
		const row = y * width;
		for (let x = 0; x < width; x += 1) {
			if ((coverage[row + x] ?? 0) > 0) {
				x0 = Math.min(x0, x);
				x1 = Math.max(x1, x + 1);
				y0 = Math.min(y0, y);
				y1 = Math.max(y1, y + 1);
			}
		}
	}
	return x1 > x0 ? { x0, x1, y0, y1 } : null;
}

function grow(box: Box, margin: number, width: number, height: number): Box {
	return {
		x0: Math.max(0, box.x0 - margin),
		x1: Math.min(width, box.x1 + margin),
		y0: Math.max(0, box.y0 - margin),
		y1: Math.min(height, box.y1 + margin),
	};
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
	if (!(radius > 0)) {
		throw new RangeError(`The radius must be positive, got ${radius}.`);
	}
	const output = new Uint8Array(size);
	const ink = inkBounds(coverage, width, height);
	if (ink === null) {
		return output;
	}
	const outerArea = grow(ink, Math.ceil(SDF_EDGE * radius), width, height);
	const innerArea = grow(ink, 1, width, height);
	const outerWidth = outerArea.x1 - outerArea.x0;
	const innerWidth = innerArea.x1 - innerArea.x0;
	const outer = new Float64Array(outerWidth * (outerArea.y1 - outerArea.y0));
	const inner = new Float64Array(innerWidth * (innerArea.y1 - innerArea.y0));
	outer.fill(INF);
	for (let y = ink.y0; y < ink.y1; y += 1) {
		for (let x = ink.x0; x < ink.x1; x += 1) {
			const alpha = (coverage[y * width + x] ?? 0) / 255;
			const outerIndex = (y - outerArea.y0) * outerWidth + (x - outerArea.x0);
			const innerIndex = (y - innerArea.y0) * innerWidth + (x - innerArea.x0);
			if (alpha >= 1) {
				outer[outerIndex] = 0;
				inner[innerIndex] = INF;
			} else if (alpha > 0) {
				const toEdge = 0.5 - alpha;
				outer[outerIndex] = toEdge > 0 ? toEdge * toEdge : 0;
				inner[innerIndex] = toEdge < 0 ? toEdge * toEdge : 0;
			}
		}
	}
	const scratch = createScratch(Math.max(width, height));
	transform2d(
		outer,
		outerArea,
		{ x0: ink.x0, x1: ink.x1, y0: outerArea.y0, y1: outerArea.y1 },
		outerArea,
		scratch,
	);
	transform2d(
		inner,
		innerArea,
		{ x0: ink.x0, x1: ink.x1, y0: innerArea.y0, y1: innerArea.y1 },
		{ x0: innerArea.x0, x1: innerArea.x1, y0: ink.y0, y1: ink.y1 },
		scratch,
	);
	for (let y = outerArea.y0; y < outerArea.y1; y += 1) {
		const insideRows = y >= innerArea.y0 && y < innerArea.y1;
		for (let x = outerArea.x0; x < outerArea.x1; x += 1) {
			const toInk = outer[(y - outerArea.y0) * outerWidth + (x - outerArea.x0)] ?? INF;
			const toBackground =
				insideRows && x >= innerArea.x0 && x < innerArea.x1
					? (inner[(y - innerArea.y0) * innerWidth + (x - innerArea.x0)] ?? INF)
					: 0;
			const distance = Math.sqrt(toInk) - Math.sqrt(toBackground);
			const value = 1 - (distance / radius + CUTOFF);
			output[y * width + x] = Math.round(255 * Math.min(1, Math.max(0, value)));
		}
	}
	return output;
}
