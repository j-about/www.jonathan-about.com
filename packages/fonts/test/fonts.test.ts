import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { type FontReport, inspectFont } from '../scripts/inspect.ts';
import {
	advanceEm,
	charactersOf,
	expandRanges,
	type FontRoleDefinition,
	fonts,
	formatUnicodeRange,
	normalLineHeightEm,
	terminalFont,
	traceFont,
} from '../src/index.ts';

const FILES = new URL('../files/', import.meta.url);

/** Upper bounds of the WOFF2 sizes, in bytes: the terminal face is on the critical path of every page. */
const BUDGETS: Readonly<Record<FontRoleDefinition['role'], number>> = {
	terminal: 16 * 1024,
	rain: 8 * 1024,
	trace: 4 * 1024,
};

const LICENCE_MARKERS: Readonly<Record<FontRoleDefinition['source']['licence'], RegExp>> = {
	'OFL-1.1': /^SIL OPEN FONT LICENSE Version 1\.1 - 26 February 2007$/m,
	'Apache-2.0': /^\s*Apache License\s+Version 2\.0, January 2004$/m,
};

interface FontFaceRule {
	readonly family: string;
	readonly style: string;
	readonly weight: string;
	readonly display: string;
	readonly src: string;
	readonly unicodeRange: string;
}

function descriptor(block: string, name: string): string {
	const match = new RegExp(`${name}\\s*:\\s*([^;]+);`).exec(block);
	if (match?.[1] === undefined) {
		throw new Error(`@font-face rule without ${name}: ${block}`);
	}
	return match[1].replace(/\s+/g, ' ').trim();
}

async function fontFaceRules(): Promise<FontFaceRule[]> {
	const css = await readFile(new URL('../src/fonts.css', import.meta.url), 'utf8');
	return [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map(([, block = '']) => ({
		family: descriptor(block, 'font-family'),
		style: descriptor(block, 'font-style'),
		weight: descriptor(block, 'font-weight'),
		display: descriptor(block, 'font-display'),
		src: descriptor(block, 'src'),
		unicodeRange: descriptor(block, 'unicode-range'),
	}));
}

const reports = new Map<string, Promise<FontReport>>();

function report(fileName: string): Promise<FontReport> {
	let pending = reports.get(fileName);
	if (pending === undefined) {
		pending = readFile(new URL(fileName, FILES)).then((bytes) =>
			inspectFont(new Uint8Array(bytes)),
		);
		reports.set(fileName, pending);
	}
	return pending;
}

describe.for(Object.values(fonts))('$role font', (font) => {
	it('declares a monospace stack that starts with its family', () => {
		expect(font.stack).toBe([`"${font.family}"`, ...font.fallback].join(', '));
		expect(font.fallback.at(-1)).toBe('monospace');
		expect(font.unicodeRange).toBe(formatUnicodeRange(font.ranges));
	});

	it('lists its code points in increasing order without repetition', () => {
		const codePoints = expandRanges(font.ranges);
		expect(
			codePoints.every(
				(codePoint, index) =>
					index === 0 || codePoint > (codePoints[index - 1] ?? Number.POSITIVE_INFINITY),
			),
		).toBe(true);
	});

	it('has one @font-face rule per file in fonts.css, with the same descriptors', async () => {
		const rules = (await fontFaceRules()).filter((rule) => rule.family === `"${font.family}"`);
		expect(rules).toEqual(
			font.files.map((file) => ({
				family: `"${font.family}"`,
				style: file.style,
				weight: String(file.weight),
				display: font.display,
				src: `url("../files/${file.fileName}") format("woff2")`,
				unicodeRange: font.unicodeRange,
			})),
		);
	});

	describe.for(font.files)('$fileName', (file) => {
		it('is resolved next to the module and stays within its size budget', async () => {
			expect(file.url).toBe(new URL(file.fileName, FILES).href);
			const bytes = await readFile(fileURLToPath(file.url));
			expect(bytes.byteLength).toBeGreaterThan(0);
			expect(bytes.byteLength).toBeLessThanOrEqual(BUDGETS[font.role]);
		});

		it('maps exactly the code points of the role, all with the same advance width', async () => {
			const facts = await report(file.fileName);
			expect(facts.format).toBe('woff2');
			expect(facts.codePoints).toEqual(expandRanges(font.ranges));
			expect(new Set(facts.advances.values())).toEqual(new Set([font.metrics.advance]));
		});

		it('has the declared metrics on every platform', async () => {
			const facts = await report(file.fileName);
			const { ascender, descender, lineGap, unitsPerEm, capHeight, xHeight } = font.metrics;
			expect(facts.unitsPerEm).toBe(unitsPerEm);
			// Windows reads the typographic metrics when USE_TYPO_METRICS is set, the Windows metrics otherwise.
			const windows = facts.useTypoMetrics ? facts.typo : facts.win;
			expect(facts.hhea).toEqual({ ascender, descender, lineGap });
			expect(windows).toEqual({ ascender, descender, lineGap });
			expect(facts.typo).toEqual({ ascender, descender, lineGap });
			expect({ capHeight: facts.capHeight, xHeight: facts.xHeight }).toEqual({
				capHeight,
				xHeight,
			});
		});

		it('keeps the name, version, copyright and licence of the original font', async () => {
			const facts = await report(file.fileName);
			expect(facts.names.get(1)).toBe(font.source.name);
			expect(facts.names.get(5)).toBe(`Version ${font.source.version}`);
			expect(facts.names.get(0)?.replaceAll('\\', '')).toBe(font.source.copyright);
			expect(facts.names.get(13)).toMatch(
				font.source.licence === 'OFL-1.1'
					? /SIL Open Font License, Version 1\.1/
					: /Apache License, Version 2\.0/,
			);
		});

		it('has no layout, hinting or vertical tables', async () => {
			const facts = await report(file.fileName);
			for (const table of ['GDEF', 'GPOS', 'GSUB', 'fpgm', 'prep', 'cvt ', 'vhea', 'vmtx']) {
				expect(facts.tables).not.toContain(table);
			}
		});
	});

	it('ships the licence of the original font next to its files', async () => {
		const licence = await readFile(new URL(font.source.licenceFile, FILES), 'utf8');
		expect(licence).toMatch(LICENCE_MARKERS[font.source.licence]);
	});
});

describe('helpers', () => {
	it('formats sorted, merged unicode ranges', () => {
		expect(
			formatUnicodeRange([
				{ first: 0x43, last: 0x45 },
				{ first: 0x20, last: 0x20 },
				{ first: 0x41, last: 0x42 },
				{ first: 0x44, last: 0x46 },
			]),
		).toBe('U+0020, U+0041-0046');
	});

	it('lists the characters of a subset', () => {
		expect(charactersOf(traceFont)).toBe(' +0123456789');
	});

	it('derives the character cell and the normal line height of the terminal face', () => {
		expect(advanceEm(terminalFont.metrics)).toBe(1228 / 2048);
		expect(normalLineHeightEm(terminalFont.metrics)).toBe(2300 / 2048);
	});
});
