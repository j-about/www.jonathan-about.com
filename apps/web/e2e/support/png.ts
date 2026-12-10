import { inflateSync } from 'node:zlib';

/**
 * Decodes the PNG of a screenshot into its pixels, so that a test can read the colours the browser
 * painted. Chromium, Firefox and WebKit all return 8 bits per channel, truecolour with or without
 * alpha, not interlaced: any other PNG is refused rather than misread. Colour space chunks (`sRGB`,
 * `sBIT`) are ignored, the stored values being the colours of the screen.
 */

/** An sRGB colour, each channel from 0 to 255. */
export type Rgb = readonly [red: number, green: number, blue: number];

export interface DecodedImage {
	readonly width: number;
	readonly height: number;
	/** The colour of the pixel in column `x` and row `y`, without its alpha. */
	pixel(x: number, y: number): Rgb;
}

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Bytes per pixel of the colour types accepted: 2 is truecolour, 6 truecolour with alpha. */
const BYTES_PER_PIXEL = new Map([
	[2, 3],
	[6, 4],
]);

interface Header {
	readonly width: number;
	readonly height: number;
	readonly bytesPerPixel: number;
}

function readHeader(data: Buffer): Header {
	const bitDepth = data.readUInt8(8);
	const colourType = data.readUInt8(9);
	const interlace = data.readUInt8(12);
	const bytesPerPixel = BYTES_PER_PIXEL.get(colourType);
	if (bitDepth !== 8 || bytesPerPixel === undefined || interlace !== 0) {
		throw new Error(
			`PNG not supported: bit depth ${bitDepth}, colour type ${colourType}, interlace ${interlace}`,
		);
	}
	return { width: data.readUInt32BE(0), height: data.readUInt32BE(4), bytesPerPixel };
}

/** The predictor of the Paeth filter: the neighbour nearest to `left + up - upLeft`. */
function paeth(left: number, up: number, upLeft: number): number {
	const estimate = left + up - upLeft;
	const toLeft = Math.abs(estimate - left);
	const toUp = Math.abs(estimate - up);
	const toUpLeft = Math.abs(estimate - upLeft);
	if (toLeft <= toUp && toLeft <= toUpLeft) {
		return left;
	}
	return toUp <= toUpLeft ? up : upLeft;
}

/** The value that the filter of a row adds to a byte, from its neighbours already decoded. */
function predictor(filter: number, left: number, up: number, upLeft: number): number {
	switch (filter) {
		case 0:
			return 0;
		case 1:
			return left;
		case 2:
			return up;
		case 3:
			return Math.floor((left + up) / 2);
		case 4:
			return paeth(left, up, upLeft);
		default:
			throw new Error(`PNG filter ${filter} unknown`);
	}
}

/** Reverses the filter of each row (PNG specification, section 9). */
function unfilter(filtered: Buffer, header: Header): Buffer {
	const { width, height, bytesPerPixel } = header;
	const stride = width * bytesPerPixel;
	const pixels = Buffer.alloc(height * stride);
	for (let row = 0; row < height; row += 1) {
		const source = row * (stride + 1);
		const target = row * stride;
		const filter = filtered.readUInt8(source);
		for (let column = 0; column < stride; column += 1) {
			const hasLeft = column >= bytesPerPixel;
			const left = hasLeft ? pixels.readUInt8(target + column - bytesPerPixel) : 0;
			const up = row > 0 ? pixels.readUInt8(target - stride + column) : 0;
			const upLeft =
				row > 0 && hasLeft ? pixels.readUInt8(target - stride + column - bytesPerPixel) : 0;
			const value = filtered.readUInt8(source + 1 + column) + predictor(filter, left, up, upLeft);
			pixels.writeUInt8(value % 256, target + column);
		}
	}
	return pixels;
}

export function decodePng(png: Buffer): DecodedImage {
	if (!png.subarray(0, SIGNATURE.length).equals(SIGNATURE)) {
		throw new Error('Not a PNG');
	}
	let header: Header | null = null;
	const compressed: Buffer[] = [];
	for (let offset = SIGNATURE.length; offset < png.length; ) {
		const length = png.readUInt32BE(offset);
		const type = png.toString('latin1', offset + 4, offset + 8);
		const data = png.subarray(offset + 8, offset + 8 + length);
		if (type === 'IHDR') {
			header = readHeader(data);
		} else if (type === 'IDAT') {
			compressed.push(data);
		}
		offset += length + 12;
	}
	if (header === null) {
		throw new Error('PNG without a header');
	}
	const { width, height, bytesPerPixel } = header;
	const pixels = unfilter(inflateSync(Buffer.concat(compressed)), header);
	return {
		width,
		height,
		pixel(x, y) {
			const start = (y * width + x) * bytesPerPixel;
			return [pixels.readUInt8(start), pixels.readUInt8(start + 1), pixels.readUInt8(start + 2)];
		},
	};
}
