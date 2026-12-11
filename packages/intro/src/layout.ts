/**
 * Screen geometry of every shot, computed from the viewport and the content
 * once per size. Lengths are CSS pixels unless stated otherwise; the trace
 * world (phases 6 to 8) uses digit heights as its unit.
 */
import { advanceEm, rainFont, terminalFont, traceFont } from '@jonathan-about/fonts';
import { countCharacters } from '@jonathan-about/shared/intro';
import { type ResolvedContent, titleCells } from './content.ts';
import type { DeviceProfile, Viewport } from './device.ts';

/** Target number of rain rows on screen: heads at 24 cells/s cross it in about a second. */
const RAIN_ROWS_TARGET = 26;
const RAIN_CELL_MIN_PX = 14;
const RAIN_CELL_MAX_PX = 46;
/** Column pitch as a fraction of the cell height, before the device density. */
const RAIN_PITCH_FACTOR = 0.74;
/** Em size of the rain glyphs as a fraction of the cell height. */
const RAIN_GLYPH_EM = 0.92;

/** Largest width, as a fraction of the screen, the title line may occupy. */
export const TITLE_MAX_WIDTH = 0.9;
/** Largest em size of the title letters, as a multiple of the rain cell height. */
const TITLE_MAX_EM = 1.3;

/** Cursor position: fractions of the screen from the left and from the top. */
export const CURSOR_LEFT = 0.06;
export const CURSOR_TOP = 0.2;
/** Right margin of the boot messages, as a fraction of the screen width. */
const TERMINAL_RIGHT_MARGIN = 0.05;
/** Preferred font size of the boot messages, as a fraction of the screen height. */
const TERMINAL_FONT_HEIGHT = 0.042;
/**
 * Smallest font size of the boot messages: that of terminal text on the
 * narrowest screens, `NARROW_FONT_SIZE_PX` of `@jonathan-about/shared/terminal`
 * (a unit test compares them). The engine does not import that module: the
 * website's build puts the modules the engine imports into the intro chunk,
 * and every page, which needs that module, would then load the chunk.
 */
export const TERMINAL_FONT_MIN_PX = 14;
const TERMINAL_FONT_MAX_PX = 34;
/** Line height of the boot messages, in em. */
const TERMINAL_LINE_HEIGHT_EM = 1.3;

/** Trace world: pitch of the grid in digit heights. */
export const TRACE_COLUMN_PITCH = 1.2;
export const TRACE_ROW_PITCH = 1.6;
export const TRACE_BLOCK_COLUMNS = 4;
/** Digit height at the first framing, as a fraction of the screen height. */
export const TRACE_START_DIGIT_HEIGHT = 0.03;
/** Distance from the top edge of the first framing to the centre of the traced number. */
const TRACE_HEADER_TOP = 1.2;
/** Distance from the traced number to the first grid row. */
const TRACE_HEADER_TO_GRID = 2;
/** Columns and rows added around the first framing, so that the grid always fills the frame. */
const TRACE_GRID_MARGIN = 6;

export interface RainLayout {
	readonly columns: number;
	readonly rows: number;
	readonly cellHeight: number;
	readonly columnPitch: number;
	/** Centre of column 0. */
	readonly firstColumnX: number;
	readonly glyphEm: number;
}

export interface TitleLetterLayout {
	readonly char: string;
	readonly letterIndex: number;
	/** Centre of the letter cell. */
	readonly x: number;
	readonly y: number;
	/** Rain cell under the letter, whose rain is replaced by the letter in phase 3. */
	readonly rainColumn: number;
	readonly rainRow: number;
}

export interface TitleLayout {
	readonly letters: readonly TitleLetterLayout[];
	readonly cellWidth: number;
	readonly em: number;
}

export interface MessageLayout {
	readonly length: number;
	/** Line and column of each character. */
	readonly charLine: Uint16Array;
	readonly charColumn: Uint16Array;
}

export interface TerminalLayout {
	/** Left edge of the first column. */
	readonly originX: number;
	/** Top edge of the first line. */
	readonly originY: number;
	readonly fontSize: number;
	/** Width of a character cell. */
	readonly advance: number;
	readonly lineHeight: number;
	/** Characters per line. */
	readonly columns: number;
	readonly messages: readonly MessageLayout[];
}

export interface TraceLayout {
	/** Screen aspect ratio (width / height). */
	readonly aspect: number;
	/** Em size of the trace face, in digit heights. */
	readonly em: number;
	/** Advance of one character of the traced number, in digit heights. */
	readonly headerPitch: number;
	/** Centre of each character of the traced number; the number is centred on x = 0, y = 0. */
	readonly headerCharX: readonly number[];
	/** Frame height of the first framing, in digit heights. */
	readonly startFrameHeight: number;
	/** Top edge of the first framing. */
	readonly startFrameTop: number;
	/** Grid columns span `firstColumn` to `firstColumn + gridColumns - 1`; column 0 is the anchor. */
	readonly firstColumn: number;
	readonly gridColumns: number;
	readonly gridRows: number;
	readonly firstRowY: number;
	/** Dive digit centre, the anchor of the grid and of every framing. */
	readonly targetX: number;
	readonly targetY: number;
}

export interface IntroLayout {
	readonly width: number;
	readonly height: number;
	readonly profile: DeviceProfile;
	readonly rain: RainLayout;
	readonly title: TitleLayout;
	readonly terminal: TerminalLayout;
	readonly trace: TraceLayout;
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

export function layoutRain(viewport: Viewport, profile: DeviceProfile): RainLayout {
	const cellHeight = clamp(viewport.height / RAIN_ROWS_TARGET, RAIN_CELL_MIN_PX, RAIN_CELL_MAX_PX);
	const columnPitch = (cellHeight * RAIN_PITCH_FACTOR) / profile.rainDensity;
	const columns = Math.max(1, Math.floor(viewport.width / columnPitch));
	return {
		columns,
		rows: Math.ceil(viewport.height / cellHeight) + 1,
		cellHeight,
		columnPitch,
		firstColumnX: (viewport.width - (columns - 1) * columnPitch) / 2,
		glyphEm: cellHeight * RAIN_GLYPH_EM,
	};
}

/**
 * The title on one line, centred: the cell pitch is the rain column pitch
 * when the line fits in `TITLE_MAX_WIDTH` of the screen at that pitch, and
 * the letters then sit on rain cells; otherwise the pitch shrinks until the
 * line fits, and the em size of the letters follows it.
 */
export function layoutTitle(
	viewport: Viewport,
	rain: RainLayout,
	words: readonly string[],
): TitleLayout {
	const { cells, cellCount } = titleCells(words);
	const pitch = Math.min(
		rain.columnPitch,
		(viewport.width * TITLE_MAX_WIDTH) / Math.max(1, cellCount),
	);
	const terminalAdvance = advanceEm(terminalFont.metrics);
	const em = Math.min(pitch / terminalAdvance, rain.cellHeight * TITLE_MAX_EM);
	const lineStart = viewport.width / 2 - ((cellCount - 1) * pitch) / 2;
	const lineY = viewport.height / 2;
	const onRainGrid = pitch === rain.columnPitch;
	const shift = Math.round((lineStart - rain.firstColumnX) / pitch);
	const rainRowY = (Math.round(lineY / rain.cellHeight - 0.5) + 0.5) * rain.cellHeight;

	const letters = cells.map((cell): TitleLetterLayout => {
		const x = onRainGrid
			? rain.firstColumnX + (shift + cell.cell) * pitch
			: lineStart + cell.cell * pitch;
		const y = onRainGrid ? rainRowY : lineY;
		return {
			char: cell.char,
			letterIndex: cell.letterIndex,
			x,
			y,
			rainColumn: clamp(
				Math.round((x - rain.firstColumnX) / rain.columnPitch),
				0,
				rain.columns - 1,
			),
			rainRow: clamp(Math.floor(y / rain.cellHeight), 0, rain.rows - 1),
		};
	});
	return { letters, cellWidth: pitch, em };
}

/** Line and column of each character, wrapping at spaces (or inside words longer than a line). */
export function wrapMessage(text: string, columns: number): MessageLayout {
	const chars = Array.from(text);
	const charLine = new Uint16Array(chars.length);
	const charColumn = new Uint16Array(chars.length);
	let line = 0;
	let column = 0;
	let index = 0;
	while (index < chars.length) {
		let wordEnd = index;
		while (wordEnd < chars.length && chars[wordEnd] !== ' ') {
			wordEnd += 1;
		}
		const wordLength = wordEnd - index;
		if (wordLength > 0 && column > 0 && column + wordLength > columns && wordLength <= columns) {
			line += 1;
			column = 0;
		}
		for (let char = index; char < wordEnd; char += 1) {
			if (column >= columns) {
				line += 1;
				column = 0;
			}
			charLine[char] = line;
			charColumn[char] = column;
			column += 1;
		}
		if (wordEnd < chars.length) {
			charLine[wordEnd] = line;
			charColumn[wordEnd] = Math.min(column, columns);
			column += 1;
		}
		index = wordEnd + 1;
	}
	return { length: chars.length, charLine, charColumn };
}

export function layoutTerminal(viewport: Viewport, content: ResolvedContent): TerminalLayout {
	const advance = advanceEm(terminalFont.metrics);
	const originX = viewport.width * CURSOR_LEFT;
	const available = viewport.width * (1 - CURSOR_LEFT - TERMINAL_RIGHT_MARGIN);
	const longest = Math.max(
		1,
		...content.content.timing.bootMessages.map((message) => countCharacters(message.text) + 1),
	);
	const fontSize = clamp(
		Math.min(viewport.height * TERMINAL_FONT_HEIGHT, available / (longest * advance)),
		TERMINAL_FONT_MIN_PX,
		TERMINAL_FONT_MAX_PX,
	);
	const columns = Math.max(1, Math.floor(available / (fontSize * advance)));
	return {
		originX,
		originY: viewport.height * CURSOR_TOP,
		fontSize,
		advance: fontSize * advance,
		lineHeight: fontSize * TERMINAL_LINE_HEIGHT_EM,
		columns,
		messages: content.content.timing.bootMessages.map((message) =>
			wrapMessage(message.text, columns),
		),
	};
}

export function layoutTrace(viewport: Viewport, content: ResolvedContent): TraceLayout {
	const aspect = viewport.width / Math.max(1, viewport.height);
	const capHeightEm = traceFont.metrics.capHeight / traceFont.metrics.unitsPerEm;
	const em = 1 / capHeightEm;
	const headerPitch = advanceEm(traceFont.metrics) * em;
	const count = content.numberChars.length;
	const headerCharX = content.numberChars.map(
		(_, index) => (index - (count - 1) / 2) * headerPitch,
	);
	const headerWidth = count * headerPitch;
	const startFrameHeight = Math.max(1 / TRACE_START_DIGIT_HEIGHT, (headerWidth * 1.15) / aspect);
	const targetX = headerCharX[content.diveCharIndex] ?? 0;
	const frameWidth = startFrameHeight * aspect;
	const leftmost = -frameWidth / 2 - targetX;
	const firstColumn = Math.floor(leftmost / TRACE_COLUMN_PITCH) - TRACE_GRID_MARGIN;
	const lastColumn = Math.ceil((frameWidth / 2 - targetX) / TRACE_COLUMN_PITCH) + TRACE_GRID_MARGIN;
	const firstRowY = TRACE_HEADER_TO_GRID;
	return {
		aspect,
		em,
		headerPitch,
		headerCharX,
		startFrameHeight,
		startFrameTop: -TRACE_HEADER_TOP,
		firstColumn,
		gridColumns: lastColumn - firstColumn + 1,
		gridRows: Math.ceil(startFrameHeight / TRACE_ROW_PITCH) + TRACE_GRID_MARGIN,
		firstRowY,
		targetX,
		targetY: 0,
	};
}

export function computeLayout(
	viewport: Viewport,
	profile: DeviceProfile,
	content: ResolvedContent,
): IntroLayout {
	const rain = layoutRain(viewport, profile);
	return {
		width: viewport.width,
		height: viewport.height,
		profile,
		rain,
		title: layoutTitle(viewport, rain, content.titleWords),
		terminal: layoutTerminal(viewport, content),
		trace: layoutTrace(viewport, content),
	};
}

/** Width of a rain glyph cell in em of the rain face. */
export const RAIN_ADVANCE_EM = advanceEm(rainFont.metrics);
