/**
 * Validation of the intro content and the facts derived from it once:
 * the absolute timeline, the title cells and the digits of the traced
 * number.
 */
import {
	computeIntroTimeline,
	type IntroTimeline,
	IntroTimingError,
} from '@jonathan-about/shared/intro';
import { IntroContentError } from './errors.ts';
import type { IntroContent } from './types.ts';

/** Empty cells between two letters of a word, and between two words, of the title. */
export const TITLE_LETTER_GAP_CELLS = 1;
export const TITLE_WORD_GAP_CELLS = 3;

/** One letter of the title on its grid of cells. */
export interface TitleCell {
	readonly char: string;
	/** Index of the letter among the letters of the title (spaces excluded). */
	readonly letterIndex: number;
	/** Line of the title (one line, or one line per word on narrow screens). */
	readonly line: number;
	/** Cell of the letter on its line, counting empty cells. */
	readonly cell: number;
}

export interface TitleLayoutCells {
	readonly cells: readonly TitleCell[];
	/** Number of cells of each line, empty cells included. */
	readonly lineCells: readonly number[];
}

export interface ResolvedContent {
	readonly content: IntroContent;
	readonly timeline: IntroTimeline;
	/** Words of the title, split on whitespace. */
	readonly titleWords: readonly string[];
	readonly titleLetterCount: number;
	/** Characters of the traced number as displayed. */
	readonly numberChars: readonly string[];
	/** Index, in `numberChars`, of each digit of the traced number. */
	readonly digitCharIndexes: readonly number[];
	/** Index, in `numberChars`, of the dive digit. */
	readonly diveCharIndex: number;
	/** Distinct characters drawn with the terminal face (title and boot messages), spaces excluded. */
	readonly terminalCharacters: readonly string[];
	/** Distinct characters drawn with the trace face: the digits, `+`, then the other characters of the number. */
	readonly traceCharacters: readonly string[];
}

/** Characters of the trace face that every intro draws. */
export const BASE_TRACE_CHARACTERS: readonly string[] = Array.from('0123456789+');

const DIGIT = /^[0-9]$/;

export function isDigit(char: string): boolean {
	return DIGIT.test(char);
}

/**
 * Validates the content and derives the facts every plan needs.
 *
 * @throws {IntroContentError} when the timing, the title or the traced number cannot be played.
 */
export function resolveContent(content: IntroContent): ResolvedContent {
	let timeline: IntroTimeline;
	try {
		timeline = computeIntroTimeline(content.timing);
	} catch (cause) {
		if (cause instanceof IntroTimingError) {
			throw new IntroContentError('invalid-timing', cause.message, { cause });
		}
		throw cause;
	}

	const titleWords = content.title
		.trim()
		.split(/\s+/u)
		.filter((word) => word.length > 0);
	if (titleWords.length === 0) {
		throw new IntroContentError('empty-title', 'The intro title is empty.');
	}

	const numberChars = Array.from(content.tracedNumber.trim());
	const digitCharIndexes: number[] = [];
	numberChars.forEach((char, index) => {
		if (isDigit(char)) {
			digitCharIndexes.push(index);
		}
	});
	if (digitCharIndexes.length === 0) {
		throw new IntroContentError('no-digit', 'The traced number contains no digit.');
	}
	const diveCharIndex = digitCharIndexes[content.diveDigitIndex];
	if (!Number.isInteger(content.diveDigitIndex) || diveCharIndex === undefined) {
		throw new IntroContentError(
			'dive-digit-out-of-range',
			`Dive digit index ${content.diveDigitIndex} is outside the ${digitCharIndexes.length} digits of the traced number.`,
		);
	}

	const terminalSet = new Set<string>();
	for (const word of titleWords) {
		for (const char of word) {
			terminalSet.add(char);
		}
	}
	for (const message of content.timing.bootMessages) {
		for (const char of message.text) {
			terminalSet.add(char);
		}
	}
	terminalSet.delete(' ');
	const traceCharacters = [...BASE_TRACE_CHARACTERS];
	for (const char of numberChars) {
		if (char.trim() !== '' && !traceCharacters.includes(char)) {
			traceCharacters.push(char);
		}
	}

	return {
		content,
		timeline,
		titleWords,
		titleLetterCount: titleWords.reduce((total, word) => total + Array.from(word).length, 0),
		numberChars,
		digitCharIndexes,
		diveCharIndex,
		terminalCharacters: Array.from(terminalSet).sort(),
		traceCharacters,
	};
}

/**
 * Cells of the title: one empty cell between letters, three between words.
 * With `oneWordPerLine`, each word starts a line of its own.
 */
export function titleCells(words: readonly string[], oneWordPerLine: boolean): TitleLayoutCells {
	const cells: TitleCell[] = [];
	const lineCells: number[] = [];
	let line = 0;
	let cell = 0;
	let letterIndex = 0;
	words.forEach((word, wordIndex) => {
		if (wordIndex > 0) {
			if (oneWordPerLine) {
				lineCells.push(cell - TITLE_LETTER_GAP_CELLS);
				line += 1;
				cell = 0;
			} else {
				cell += TITLE_WORD_GAP_CELLS - TITLE_LETTER_GAP_CELLS;
			}
		}
		for (const char of word) {
			cells.push({ char, letterIndex, line, cell });
			letterIndex += 1;
			cell += 1 + TITLE_LETTER_GAP_CELLS;
		}
	});
	lineCells.push(cell - TITLE_LETTER_GAP_CELLS);
	return { cells, lineCells };
}
