/**
 * Measures of an ASCII drawing and the line-ending handling that keeps the
 * stored text byte for byte.
 *
 * The measures describe the drawing as the website draws it (`drawnArt` from
 * `@jonathan-about/shared/terminal`): without the whitespace at line ends and
 * the blank lines at its start and end. The stored text keeps them.
 *
 * A browser textarea only ever holds line feeds: it turns the CR LF and CR
 * line breaks of the text it is given into LF, and typing a line break adds
 * an LF. The editor therefore shows the text with LF line breaks and, when
 * the stored text uses CR LF or CR throughout, writes the edited text back
 * with that line break. Nothing else is changed: spaces, tabs and trailing
 * whitespace are kept as typed.
 */

import { artColumns, drawnArt, lineColumns } from '@jonathan-about/shared/terminal';

export type LineEnding = 'none' | 'LF' | 'CRLF' | 'CR' | 'mixed';

const LINE_BREAK = /\r\n|\r|\n/g;

const LINE_BREAK_TEXT: Readonly<Record<'LF' | 'CRLF' | 'CR', string>> = {
	LF: '\n',
	CRLF: '\r\n',
	CR: '\r',
};

export interface ArtMeasures {
	/** Width of the drawing in terminal columns: its widest line drawn (`artColumns`). */
	readonly columns: number;
	/** Rows of the drawing: the lines drawn. */
	readonly rows: number;
	readonly lineEnding: LineEnding;
	/** Tabs in the lines drawn. */
	readonly tabs: number;
	/**
	 * Blank lines of the text left out at the start and end of the drawing; a
	 * line break at the very end of the text does not start another line.
	 */
	readonly blankEdgeLines: number;
	/** Whether some line drawn ends with whitespace in the text, which is left out. */
	readonly trailingWhitespace: boolean;
	/**
	 * Numbers of the lines wider than the limit given to `measureArt`, from 1,
	 * as the editor numbers the lines of the text.
	 */
	readonly linesOverLimit: readonly number[];
}

/** Line-break style of `text`. */
export function lineEndingOf(text: string): LineEnding {
	const kinds = new Set<LineEnding>();
	for (const [lineBreak] of text.matchAll(LINE_BREAK)) {
		kinds.add(lineBreak === '\r\n' ? 'CRLF' : lineBreak === '\r' ? 'CR' : 'LF');
	}
	if (kinds.size === 0) {
		return 'none';
	}
	const [only] = kinds;
	return kinds.size === 1 && only !== undefined ? only : 'mixed';
}

/** Lines of `text`, without the empty line that follows a final line break. */
export function linesOf(text: string): string[] {
	if (text === '') {
		return [];
	}
	const lines = text.split(LINE_BREAK);
	if (lines.length > 1 && lines.at(-1) === '') {
		lines.pop();
	}
	return lines;
}

/** Measures of the drawing of `text`, with the lines wider than `columnLimit` columns. */
export function measureArt(text: string, columnLimit: number): ArtMeasures {
	const textLines = linesOf(text);
	const { lines, firstLine } = drawnArt(text);
	const linesOverLimit: number[] = [];
	lines.forEach((line, index) => {
		if (lineColumns(line) > columnLimit) {
			linesOverLimit.push(firstLine + index + 1);
		}
	});
	return {
		columns: artColumns(lines),
		rows: lines.length,
		lineEnding: lineEndingOf(text),
		tabs: lines.reduce((count, line) => count + Array.from(line.matchAll(/\t/g)).length, 0),
		blankEdgeLines: textLines.length - lines.length,
		trailingWhitespace: lines.some((line, index) => line !== textLines[firstLine + index]),
		linesOverLimit,
	};
}

/** Text as the editor holds it: every line break is an LF. */
export function toEditorText(stored: string): string {
	return stored.replace(LINE_BREAK, '\n');
}

/**
 * Value to store for the text typed in the editor: the typed text itself,
 * with its LF line breaks written as CR LF or CR when the stored text used
 * that line break throughout.
 */
export function toStoredText(typed: string, previous: string | null): string {
	const lineEnding = previous === null ? 'none' : lineEndingOf(previous);
	if (lineEnding === 'CRLF' || lineEnding === 'CR') {
		return typed.replaceAll('\n', LINE_BREAK_TEXT[lineEnding]);
	}
	return typed;
}
