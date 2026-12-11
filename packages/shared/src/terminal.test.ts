import { describe, expect, it } from 'vitest';
import {
	artColumns,
	BUTTON_BRACKET_COLUMNS,
	COLUMN_WIDTH_EM,
	drawnArt,
	GATE_CONNECT_MAX_LENGTH,
	GATE_CURSOR_COLUMNS,
	lineColumns,
	NARROW_FONT_SIZE_PX,
	NARROW_GUTTER_PX,
	SMALLEST_VIEWPORT,
	SMALLEST_VIEWPORT_COLUMNS,
	TAB_SIZE,
	TERMINAL_COLOURS,
} from './terminal.ts';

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

describe('lineColumns', () => {
	it('expands tabs to the next tab stop', () => {
		expect(TAB_SIZE).toBe(8);
		expect(lineColumns('\t')).toBe(8);
		expect(lineColumns('a\tb')).toBe(9);
		expect(lineColumns('1234567\tx')).toBe(9);
		expect(lineColumns('12345678\tx')).toBe(17);
		expect(lineColumns('\t\t\t\tABCDEFGHIJ')).toBe(42);
	});

	it('counts one column per code point', () => {
		expect(lineColumns('')).toBe(0);
		expect(lineColumns('é—€')).toBe(3);
		expect(lineColumns('😀a')).toBe(2);
	});
});

describe('drawnArt', () => {
	it('splits at every kind of line break', () => {
		expect(drawnArt('a\r\nb\rc\nd')).toEqual({ lines: ['a', 'b', 'c', 'd'], firstLine: 0 });
	});

	it('removes the whitespace at the end of each line, and only there', () => {
		expect(drawnArt('  a \t\n\tb\u00a0\u3000\n c  d  ').lines).toEqual(['  a', '\tb', ' c  d']);
	});

	it('leaves out the blank lines at the start and the end, and counts those at the start', () => {
		expect(drawnArt('\n \t\r\n  x \n\n \ny\n  \n\n')).toEqual({
			lines: ['  x', '', '', 'y'],
			firstLine: 2,
		});
	});

	it('draws nothing for empty or blank text', () => {
		expect(drawnArt('')).toEqual({ lines: [], firstLine: 0 });
		expect(drawnArt(' \n\t\r\n\n')).toEqual({ lines: [], firstLine: 0 });
	});
});

describe('artColumns', () => {
	it('gives the width of the widest line, tabs to their stop', () => {
		expect(artColumns(['ab', '\tc', ''])).toBe(9);
		expect(artColumns([])).toBe(0);
	});
});

describe('SMALLEST_VIEWPORT_COLUMNS', () => {
	it('is the number of columns between the gutters of a 320 px viewport: 36', () => {
		const room = SMALLEST_VIEWPORT.width - 2 * NARROW_GUTTER_PX;
		const column = NARROW_FONT_SIZE_PX * COLUMN_WIDTH_EM;
		expect(SMALLEST_VIEWPORT_COLUMNS).toBe(36);
		expect(SMALLEST_VIEWPORT_COLUMNS * column).toBeLessThanOrEqual(room);
		expect((SMALLEST_VIEWPORT_COLUMNS + 1) * column).toBeGreaterThan(room);
	});
});

describe('GATE_CONNECT_MAX_LENGTH', () => {
	it('leaves the cursor, its gap and the brackets room on the 36 columns: 30 characters', () => {
		expect(GATE_CONNECT_MAX_LENGTH).toBe(30);
		expect(GATE_CURSOR_COLUMNS + BUTTON_BRACKET_COLUMNS + GATE_CONNECT_MAX_LENGTH).toBe(
			SMALLEST_VIEWPORT_COLUMNS,
		);
	});
});
