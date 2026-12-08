/**
 * Mean relative luminance of overlapping screen areas, for the flash test.
 *
 * WCAG 2.3.1 measures flashes over any area of 341 × 256 pixels at
 * 1024 × 768 (a quarter of the central 10° of vision). The areas here are
 * that size, placed every `stride` pixels in both directions, with a last
 * row and column flush with the right and bottom edges.
 */

/** sRGB channel (0 to 255) to linear light. */
const LINEAR: Float64Array = Float64Array.from({ length: 256 }, (_, value) => {
	const channel = value / 255;
	return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
});

export interface AreaGrid {
	readonly width: number;
	readonly height: number;
	readonly areaWidth: number;
	readonly areaHeight: number;
	/** Left edges of the areas. */
	readonly xs: readonly number[];
	/** Top edges of the areas. */
	readonly ys: readonly number[];
}

function starts(size: number, area: number, stride: number): number[] {
	const last = Math.max(0, size - area);
	const result: number[] = [];
	for (let start = 0; start < last; start += stride) {
		result.push(start);
	}
	result.push(last);
	return result;
}

export function areaGrid(
	width: number,
	height: number,
	areaWidth: number,
	areaHeight: number,
	stride: number,
): AreaGrid {
	return {
		width,
		height,
		areaWidth,
		areaHeight,
		xs: starts(width, areaWidth, stride),
		ys: starts(height, areaHeight, stride),
	};
}

/** Relative luminance of each pixel of RGBA bytes, with every channel scaled by `opacity` over black. */
export function pixelLuminance(
	rgba: Uint8ClampedArray,
	opacity: number,
	out: Float64Array,
): Float64Array {
	const pixels = Math.min(out.length, rgba.length / 4);
	for (let pixel = 0; pixel < pixels; pixel += 1) {
		const offset = pixel * 4;
		const red = LINEAR[Math.round((rgba[offset] ?? 0) * opacity)] ?? 0;
		const green = LINEAR[Math.round((rgba[offset + 1] ?? 0) * opacity)] ?? 0;
		const blue = LINEAR[Math.round((rgba[offset + 2] ?? 0) * opacity)] ?? 0;
		out[pixel] = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
	}
	return out;
}

/**
 * Mean luminance of every area of `grid`, row by row, from per-pixel
 * luminance, through a summed-area table held in `table`
 * (`(width + 1) × (height + 1)` entries).
 */
export function areaMeans(
	luminance: Float64Array,
	grid: AreaGrid,
	table: Float64Array,
	out: Float64Array,
): Float64Array {
	const { width, height } = grid;
	const stride = width + 1;
	table.fill(0, 0, stride);
	for (let y = 0; y < height; y += 1) {
		let rowSum = 0;
		table[(y + 1) * stride] = 0;
		for (let x = 0; x < width; x += 1) {
			rowSum += luminance[y * width + x] ?? 0;
			table[(y + 1) * stride + x + 1] = (table[y * stride + x + 1] ?? 0) + rowSum;
		}
	}
	const area = grid.areaWidth * grid.areaHeight;
	let index = 0;
	for (const top of grid.ys) {
		const bottom = Math.min(height, top + grid.areaHeight);
		for (const left of grid.xs) {
			const right = Math.min(width, left + grid.areaWidth);
			const sum =
				(table[bottom * stride + right] ?? 0) -
				(table[top * stride + right] ?? 0) -
				(table[bottom * stride + left] ?? 0) +
				(table[top * stride + left] ?? 0);
			out[index] = sum / area;
			index += 1;
		}
	}
	return out;
}
