/**
 * Dimensions and colours of the terminal, shared by the website, which lays
 * the terminal out, and the Studio extensions, which preview content as the
 * website shows it.
 */

/** Smallest viewport the website supports, in CSS pixels. */
export const SMALLEST_VIEWPORT = { width: 320, height: 568 } as const;

/**
 * Font size of terminal text, ASCII logos included, in CSS pixels, on
 * viewports wider than 26rem. Narrower viewports have NARROW_FONT_SIZE_PX.
 */
export const TERMINAL_FONT_SIZE_PX = 16;

/** Font size of terminal text on viewports at most 26rem wide, in CSS pixels. */
export const NARROW_FONT_SIZE_PX = 14;

/**
 * Space between each side of a viewport at most 26rem wide and the terminal
 * text (the website's `--gutter`), in CSS pixels.
 */
export const NARROW_GUTTER_PX = 8;

/**
 * Width of a column of terminal text, as a multiple of the font size, with
 * which the website's stylesheet sizes ASCII logos: the advance of the
 * terminal face, 0.599609375 em, rounded up.
 */
export const COLUMN_WIDTH_EM = 0.6;

/**
 * Columns of terminal text on the smallest viewport: those that fit between
 * its gutters at NARROW_FONT_SIZE_PX on a page split into screens, beside
 * which no scroll bar takes from that width (the page does not scroll and the
 * website's output area shows none). ASCII art wider than this is drawn
 * smaller than the text on that viewport. A page that scrolls as a document
 * has the window's scroll bar: a classic one, drawn beside the page rather
 * than over it, takes its width from the text, and art is drawn smaller there
 * from fewer columns (34 beside a scroll bar of 15 px).
 */
export const SMALLEST_VIEWPORT_COLUMNS = Math.floor(
	(SMALLEST_VIEWPORT.width - 2 * NARROW_GUTTER_PX) / (NARROW_FONT_SIZE_PX * COLUMN_WIDTH_EM),
);

/** Columns of the brackets the website draws around a button label: `[ ` and ` ]`. */
export const BUTTON_BRACKET_COLUMNS = 4;

/**
 * Columns of the gate's connect row before its button: the block cursor, one
 * column wide, and the gap of one column after it.
 */
export const GATE_CURSOR_COLUMNS = 2;

/**
 * Longest label of the gate's connect button (`ui_gate_connect`), in
 * characters: the row holds the cursor, the gap after it and the label in
 * brackets on one line of the smallest viewport.
 */
export const GATE_CONNECT_MAX_LENGTH =
	SMALLEST_VIEWPORT_COLUMNS - GATE_CURSOR_COLUMNS - BUTTON_BRACKET_COLUMNS;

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
