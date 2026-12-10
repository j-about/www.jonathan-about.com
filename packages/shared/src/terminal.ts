/**
 * Dimensions and colours of the terminal, shared by the website, which lays
 * the terminal out, and the Studio extensions, which preview content as the
 * website shows it.
 */

/** Smallest viewport the website supports, in CSS pixels. */
export const SMALLEST_VIEWPORT = { width: 320, height: 568 } as const;

/**
 * Columns of terminal text available on the smallest viewport. Content wider
 * than this (an ASCII logo, for example) is scaled down on that viewport.
 */
export const SMALLEST_VIEWPORT_COLUMNS = 36;

/**
 * Font size of terminal text, ASCII logos included, in CSS pixels, on every
 * viewport wide enough for its lines. On narrower viewports the website sets
 * the text smaller so that SMALLEST_VIEWPORT_COLUMNS columns still fit.
 */
export const TERMINAL_FONT_SIZE_PX = 16;

/**
 * Tab stops of terminal text, in columns: a tab moves the text to the next
 * multiple of this width. The website and the Studio previews render tabs
 * with this CSS `tab-size`.
 */
export const TAB_SIZE = 8;

/**
 * Line height of ASCII art, as a multiple of its font size: rows sit closer
 * than the lines of terminal text, so that a drawing keeps its proportions.
 */
export const ASCII_ART_LINE_HEIGHT = 1.15;

/** Width of a line of terminal text in columns: one per code point, a tab up to the next stop. */
export function lineColumns(line: string): number {
	let column = 0;
	for (const character of line) {
		column = character === '\t' ? (Math.floor(column / TAB_SIZE) + 1) * TAB_SIZE : column + 1;
	}
	return column;
}

/** ASCII art as the website draws it (`drawnArt`). */
export interface DrawnArt {
	/** Lines drawn, each without the whitespace at its end. */
	readonly lines: readonly string[];
	/**
	 * Index, from 0, of the first line drawn among the lines of the text: the
	 * number of blank lines left out before it. 0 when nothing is drawn.
	 */
	readonly firstLine: number;
}

/** Line breaks of stored text: LF, CR LF and CR. */
const LINE_BREAK = /\r\n|\r|\n/;

/**
 * ASCII art as the website draws it: the text split at every line break,
 * without the whitespace at the end of each line (what `trimEnd` removes:
 * spaces, tabs and the other Unicode white space), and without the lines left
 * blank by that at its start and end. Blank lines between drawn lines stay.
 */
export function drawnArt(text: string): DrawnArt {
	const lines = text.split(LINE_BREAK).map((line) => line.trimEnd());
	const firstLine = lines.findIndex((line) => line !== '');
	if (firstLine === -1) {
		return { lines: [], firstLine: 0 };
	}
	const end = lines.findLastIndex((line) => line !== '') + 1;
	return { lines: lines.slice(firstLine, end), firstLine };
}

/** Width of ASCII art in terminal columns: the width of its widest line, 0 without lines. */
export function artColumns(lines: readonly string[]): number {
	return lines.reduce((widest, line) => Math.max(widest, lineColumns(line)), 0);
}

/** Colours of the terminal after the intro, sampled from the reference. */
export const TERMINAL_COLOURS = {
	background: '#000000',
	/** Stroke core of the terminal text. */
	text: '#79FDAD',
	/** Halo of the phosphor glow around the text. */
	glow: '#3EB15D',
	/** Block cursor. */
	cursor: '#B2F7D9',
} as const;
