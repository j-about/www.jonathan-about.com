/**
 * Palette of the intro and colour arithmetic.
 *
 * Colours are sRGB hex values. Relative luminance follows WCAG 2.2
 * (linearised sRGB, Rec. 709 coefficients); the flash limiter and the
 * frame-capture test use the same formula.
 */

export interface Rgb {
	/** sRGB channels in [0, 1]. */
	readonly r: number;
	readonly g: number;
	readonly b: number;
}

export const palette = {
	background: '#000000',
	/** Rain trail, typical. */
	rainTrail: '#24833e',
	/** Rain tail, brightest and darkest end. */
	rainTailBright: '#006d20',
	rainTailDim: '#0c200a',
	/** Rain glyphs just behind the head. */
	rainBright: '#4cbf67',
	rainHead: '#87e3ae',
	rainHeadCore: '#b2f7d9',
	terminalCore: '#79fdad',
	terminalGlow: '#3eb15d',
	cursor: '#b2f7d9',
	/** Cycling digits of the trace grid. */
	traceTypical: '#2a6a3b',
	/** Locked digits of the traced number. */
	traceBright: '#47ba7e',
	traceBrightest: '#70de97',
	tunnel: '#2cb54d',
	tunnelPeak: '#8affae',
	tunnelPeakCore: '#bbfed1',
	/** Cool-white point of light of phase 10. */
	bloom: '#eaf3ff',
} as const;

export type PaletteColor = keyof typeof palette;

/** Parses `#rrggbb`. */
export function parseHex(hex: string): Rgb {
	const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
	if (match === null) {
		throw new RangeError(`Expected a #rrggbb colour, received ${hex}.`);
	}
	const [, red = '00', green = '00', blue = '00'] = match;
	return {
		r: Number.parseInt(red, 16) / 255,
		g: Number.parseInt(green, 16) / 255,
		b: Number.parseInt(blue, 16) / 255,
	};
}

/** sRGB channel value to linear light. */
export function srgbToLinear(channel: number): number {
	return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance of an sRGB colour, in [0, 1]. */
export function relativeLuminance(color: Rgb): number {
	return (
		0.2126 * srgbToLinear(color.r) + 0.7152 * srgbToLinear(color.g) + 0.0722 * srgbToLinear(color.b)
	);
}

/** Relative luminance of 8-bit sRGB channels. */
export function relativeLuminance8(red: number, green: number, blue: number): number {
	return relativeLuminance({ r: red / 255, g: green / 255, b: blue / 255 });
}

/** Component-wise interpolation of two colours in sRGB space. */
export function mixRgb(from: Rgb, to: Rgb, amount: number): Rgb {
	return {
		r: from.r + (to.r - from.r) * amount,
		g: from.g + (to.g - from.g) * amount,
		b: from.b + (to.b - from.b) * amount,
	};
}

/** Multiplies every channel, as drawing at reduced intensity over black does. */
export function scaleRgb(color: Rgb, factor: number): Rgb {
	return { r: color.r * factor, g: color.g * factor, b: color.b * factor };
}

/** `rgb()` CSS notation of a colour. */
export function cssRgb(color: Rgb): string {
	const channel = (value: number): number => Math.round(Math.min(1, Math.max(0, value)) * 255);
	return `rgb(${channel(color.r)} ${channel(color.g)} ${channel(color.b)})`;
}

/** Parsed palette, for code that works with channel values. */
export const paletteRgb: Readonly<Record<PaletteColor, Rgb>> = Object.fromEntries(
	Object.entries(palette).map(([name, hex]) => [name, parseHex(hex)]),
) as Record<PaletteColor, Rgb>;
