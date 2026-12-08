import { describe, expect, it } from 'vitest';
import {
	lineColumns,
	lineEndingOf,
	linesOf,
	measureArt,
	toEditorText,
	toStoredText,
} from '../src/art.ts';
import { seededLogo } from './seed.ts';

describe('measureArt', () => {
	it('measures the seeded logo: 35 columns, 18 rows, LF line breaks', () => {
		expect(measureArt(seededLogo, 36)).toEqual({
			columns: 35,
			rows: 18,
			lineEnding: 'LF',
			tabs: 0,
			linesOverLimit: [],
		});
	});

	it('lists the lines wider than the limit, numbered from one', () => {
		const text = ['x'.repeat(36), 'x'.repeat(37), 'x', 'x'.repeat(40)].join('\n');
		const measures = measureArt(text, 36);
		expect(measures.columns).toBe(40);
		expect(measures.linesOverLimit).toEqual([2, 4]);
	});

	it('counts trailing spaces as columns', () => {
		expect(measureArt('ab   ', 36).columns).toBe(5);
	});

	it('counts zero rows for empty text and no extra row after a final line break', () => {
		expect(measureArt('', 36).rows).toBe(0);
		expect(measureArt('a\nb\n', 36).rows).toBe(2);
		expect(measureArt('a\n\n', 36).rows).toBe(2);
		expect(measureArt('\n', 36).rows).toBe(1);
	});

	it('counts the tabs', () => {
		expect(measureArt('\ta\tb', 36).tabs).toBe(2);
	});
});

describe('lineColumns', () => {
	it('expands tabs to the next multiple of eight columns', () => {
		expect(lineColumns('\t')).toBe(8);
		expect(lineColumns('a\tb')).toBe(9);
		expect(lineColumns('1234567\tx')).toBe(9);
		expect(lineColumns('12345678\tx')).toBe(17);
	});

	it('counts one column per code point', () => {
		expect(lineColumns('é—€')).toBe(3);
	});
});

describe('lineEndingOf', () => {
	it.each([
		['abc', 'none'],
		['a\nb', 'LF'],
		['a\r\nb\r\n', 'CRLF'],
		['a\rb', 'CR'],
		['a\nb\r\nc', 'mixed'],
	] as const)('reads %j as %s', (text, lineEnding) => {
		expect(lineEndingOf(text)).toBe(lineEnding);
	});
});

describe('linesOf', () => {
	it('splits on every kind of line break', () => {
		expect(linesOf('a\r\nb\rc\nd')).toEqual(['a', 'b', 'c', 'd']);
	});
});

describe('line endings between the stored text and the editor', () => {
	it('shows every line break as LF in the editor', () => {
		expect(toEditorText('a\r\nb\rc\n')).toBe('a\nb\nc\n');
	});

	it('stores LF text exactly as typed, tabs and trailing spaces included', () => {
		const typed = ' \t x  \n\ty \t\n';
		expect(toStoredText(typed, 'previous\nvalue')).toBe(typed);
		expect(toStoredText(typed, null)).toBe(typed);
	});

	it('writes the edited text back with the CR LF line breaks of the stored text', () => {
		expect(toStoredText('a \nb\t\n', 'x\r\ny\r\n')).toBe('a \r\nb\t\r\n');
	});

	it('writes the edited text back with the CR line breaks of the stored text', () => {
		expect(toStoredText('a\nb', 'x\ry')).toBe('a\rb');
	});

	it('keeps LF line breaks when the stored text mixed them', () => {
		expect(toStoredText('a\nb', 'x\ny\r\nz')).toBe('a\nb');
	});

	it('round-trips the seeded logo unchanged', () => {
		expect(toStoredText(toEditorText(seededLogo), seededLogo)).toBe(seededLogo);
	});

	it('round-trips a CR LF drawing unchanged', () => {
		const stored = seededLogo.replaceAll('\n', '\r\n');
		expect(toStoredText(toEditorText(stored), stored)).toBe(stored);
	});
});
