import type { DecodedImage, Rgb } from './png.ts';

/** WCAG 2.2 relative luminance and contrast ratio of sRGB colours. */

const LINEAR = Array.from({ length: 256 }, (_, value) => {
	const channel = value / 255;
	return channel <= 0.040_45 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
});

function linear(channel: number): number {
	const value = LINEAR[channel];
	if (value === undefined) {
		throw new RangeError(`Colour channel ${channel} is not an integer from 0 to 255`);
	}
	return value;
}

export function relativeLuminance([red, green, blue]: Rgb): number {
	return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
}

export function contrastRatio(first: Rgb, second: Rgb): number {
	const [lighter, darker] = [relativeLuminance(first), relativeLuminance(second)].sort(
		(a, b) => b - a,
	);
	return ((lighter ?? 0) + 0.05) / ((darker ?? 0) + 0.05);
}

/** The colour of a CSS hex colour `#rrggbb`, in any letter case. */
export function hexColour(hex: string): Rgb {
	const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/iu.exec(hex.trim());
	if (match === null) {
		throw new Error(`Not a #rrggbb colour: ${hex}`);
	}
	const [, red = '', green = '', blue = ''] = match;
	return [Number.parseInt(red, 16), Number.parseInt(green, 16), Number.parseInt(blue, 16)];
}

/** The pixel of the image with the highest relative luminance. */
export function lightestPixel(image: DecodedImage): Rgb {
	let lightest: Rgb = [0, 0, 0];
	let luminance = 0;
	for (let y = 0; y < image.height; y += 1) {
		for (let x = 0; x < image.width; x += 1) {
			const pixel = image.pixel(x, y);
			const pixelLuminance = relativeLuminance(pixel);
			if (pixelLuminance > luminance) {
				lightest = pixel;
				luminance = pixelLuminance;
			}
		}
	}
	return lightest;
}
