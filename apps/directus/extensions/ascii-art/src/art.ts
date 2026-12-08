/**
 * Measures of an ASCII drawing and the line-ending handling that keeps the
 * stored text byte for byte.
 *
 * A browser textarea only ever holds line feeds: it turns the CR LF and CR
 * line breaks of the text it is given into LF, and typing a line break adds
 * an LF. The editor therefore shows the text with LF line breaks and, when
 * the stored text uses CR LF or CR throughout, writes the edited text back
 * with that line break. Nothing else is changed: spaces, tabs and trailing
 * whitespace are kept as typed.
 */

/** Tab stops of the terminal, in columns (the CSS `tab-size` of the preview). */
export const TAB_SIZE = 8;

export type LineEnding = 'none' | 'LF' | 'CRLF' | 'CR' | 'mixed';

const LINE_BREAK = /\r\n|\r|\n/g;

const LINE_BREAK_TEXT: Readonly<Record<'LF' | 'CRLF' | 'CR', string>> = {
	LF: '\n',
	CRLF: '\r\n',
	CR: '\r',
};

export interface ArtMeasures {
	/** Width of the widest line, in terminal columns, with tabs expanded to the next tab stop. */
	readonly columns: number;
	/** Number of lines; a line break at the very end does not start another line. */
	readonly rows: number;
	readonly lineEnding: LineEnding;
	readonly tabs: number;
	/** One-based numbers of the lines wider than the limit given to `measureArt`. */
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

/** Width of one line in terminal columns: one column per code point, tabs to the next stop. */
export function lineColumns(line: string): number {
	let column = 0;
	for (const character of line) {
		column = character === '\t' ? (Math.floor(column / TAB_SIZE) + 1) * TAB_SIZE : column + 1;
	}
	return column;
}

export function measureArt(text: string, columnLimit: number): ArtMeasures {
	const lines = linesOf(text);
	const widths = lines.map(lineColumns);
	const linesOverLimit: number[] = [];
	widths.forEach((width, index) => {
		if (width > columnLimit) {
			linesOverLimit.push(index + 1);
		}
	});
	return {
		columns: widths.reduce((widest, width) => Math.max(widest, width), 0),
		rows: lines.length,
		lineEnding: lineEndingOf(text),
		tabs: Array.from(text.matchAll(/\t/g)).length,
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
