import { describe, expect, it } from 'vitest';
import { TERMINAL_COLOURS } from './terminal.ts';

/** WCAG 2.2 relative luminance of an sRGB colour written `#rrggbb`. */
function luminance(hex: string): number {
	const channels = [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16) / 255);
	const [red = 0, green = 0, blue = 0] = channels.map((channel) =>
		channel <= 0.040_45 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
	);
	return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(foreground: string, background: string): number {
	const [lighter, darker] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
	return ((lighter ?? 0) + 0.05) / ((darker ?? 0) + 0.05);
}

describe('TERMINAL_COLOURS', () => {
	it('gives the text at least 7:1 against the background', () => {
		expect(contrast(TERMINAL_COLOURS.text, TERMINAL_COLOURS.background)).toBeGreaterThanOrEqual(7);
	});

	it('gives the cursor at least 3:1 against the background', () => {
		expect(contrast(TERMINAL_COLOURS.cursor, TERMINAL_COLOURS.background)).toBeGreaterThanOrEqual(
			3,
		);
	});
});
