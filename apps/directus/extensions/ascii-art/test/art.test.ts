import { artColumns, drawnArt } from '@jonathan-about/shared/terminal';
import { describe, expect, it } from 'vitest';
import { lineEndingOf, linesOf, measureArt, toEditorText, toStoredText } from '../src/art.ts';
import { seededLogo } from './seed.ts';

describe('measureArt', () => {
	it('measures the seeded logo as the website draws it: 34 columns, 18 rows', () => {
		expect(measureArt(seededLogo, 36)).toEqual({
			columns: 34,
			rows: 18,
			lineEnding: 'LF',
			tabs: 0,
			blankEdgeLines: 0,
			trailingWhitespace: true,
			linesOverLimit: [],
		});
	});

	it('lists the lines wider than the limit, numbered from one', () => {
		const text = ['x'.repeat(36), 'x'.repeat(37), 'x', 'x'.repeat(40)].join('\n');
		const measures = measureArt(text, 36);
		expect(measures.columns).toBe(40);
		expect(measures.linesOverLimit).toEqual([2, 4]);
	});

	it('numbers the lines over the limit as the editor does, blank lines at the start included', () => {
		const text = ['', '  ', 'x'.repeat(37), 'x', '', 'x'.repeat(38), ''].join('\r\n');
		const measures = measureArt(text, 36);
		expect(measures.rows).toBe(4);
		expect(measures.blankEdgeLines).toBe(2);
		expect(measures.linesOverLimit).toEqual([3, 6]);
	});

	it('leaves the whitespace at line ends out of the columns, as the website does', () => {
		expect(measureArt('ab   ', 36)).toMatchObject({ columns: 2, trailingWhitespace: true });
		expect(measureArt(`ab${' '.repeat(40)}\t`, 36)).toMatchObject({
			columns: 2,
			linesOverLimit: [],
		});
		expect(measureArt('  ab', 36)).toMatchObject({ columns: 4, trailingWhitespace: false });
	});

	it('leaves the blank lines at the start and end out of the rows, not those between', () => {
		expect(measureArt('\n \na\n\nb\n\t\n\n', 36)).toMatchObject({
			rows: 3,
			blankEdgeLines: 4,
			trailingWhitespace: false,
		});
		expect(measureArt('a\nb\n', 36)).toMatchObject({ rows: 2, blankEdgeLines: 0 });
	});

	it('counts nothing for empty or blank text', () => {
		expect(measureArt('', 36)).toMatchObject({ columns: 0, rows: 0, blankEdgeLines: 0 });
		expect(measureArt('\n', 36)).toMatchObject({ columns: 0, rows: 0, blankEdgeLines: 1 });
		expect(measureArt(' \n\t', 36)).toMatchObject({ columns: 0, rows: 0, blankEdgeLines: 2 });
	});

	it('counts the tabs drawn, not those at line ends', () => {
		expect(measureArt('\ta\tb\t', 36).tabs).toBe(2);
	});

	it('measures as the website draws: drawnArt from the shared terminal module', () => {
		const text = '\r\n  \r\n /\\ \t\r\n\t/--\\\r\n \r\n';
		const { lines } = drawnArt(text);
		const measures = measureArt(text, 36);
		expect(measures.rows).toBe(lines.length);
		expect(measures.columns).toBe(artColumns(lines));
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
