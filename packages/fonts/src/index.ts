/**
 * Self-hosted, subset web fonts of the website, the intro engine and the
 * Directus Studio extensions.
 *
 * Each role (terminal text, digital rain, traced digits) has one family, one
 * WOFF2 file per weight and the exact character set of that file. The
 * `@font-face` rules in `fonts.css` declare the same families, files and
 * ranges; the tests keep both in step with the committed files.
 *
 * File URLs are written as `new URL('../files/<file>', import.meta.url)` so
 * that a bundler which understands the pattern (Vite in client builds) emits
 * the file and rewrites the URL. Where the pattern is not rewritten (a Vite
 * SSR build, Node.js, a Rollup build without an asset plugin) the URL points
 * at the file next to this module, which is a `file:` URL on a server.
 */
import {
	type CodePointRange,
	expandRanges,
	formatUnicodeRange,
	rainRanges,
	terminalRanges,
	traceRanges,
} from './subsets.ts';

export type { CodePointRange } from './subsets.ts';
export { expandRanges, formatUnicodeRange } from './subsets.ts';

export type FontRole = 'terminal' | 'rain' | 'trace';

export interface FontFile {
	/** Name of the file in the package's `files/` directory. */
	readonly fileName: string;
	/** URL of the file, resolved from this module (see the module documentation). */
	readonly url: string;
	readonly weight: number;
	readonly style: 'normal';
}

/**
 * Metrics of the face in font design units. Every glyph of a subset has the
 * same advance width, so a character cell is `advance / unitsPerEm` em wide
 * (equal to the CSS `ch` unit), and `line-height: normal` is
 * `(ascender - descender + lineGap) / unitsPerEm` em.
 */
export interface FontMetrics {
	readonly unitsPerEm: number;
	readonly advance: number;
	readonly ascender: number;
	/** Negative: distance below the baseline. */
	readonly descender: number;
	readonly lineGap: number;
	readonly capHeight: number;
	readonly xHeight: number;
}

/** Original font the subset is made from. */
export interface FontSource {
	readonly name: string;
	readonly version: string;
	readonly copyright: string;
	readonly licence: 'OFL-1.1' | 'Apache-2.0';
	/** Name of the licence file in the package's `files/` directory. */
	readonly licenceFile: string;
}

export interface FontRoleDefinition {
	readonly role: FontRole;
	/** Family name declared by the `@font-face` rules. */
	readonly family: string;
	/** Fallback families as CSS tokens, ending with the generic `monospace`. */
	readonly fallback: readonly string[];
	/** Value of the CSS `font-family` property, also valid in a canvas `font` string. */
	readonly stack: string;
	/** Value of the `font-display` descriptor. */
	readonly display: 'swap' | 'block';
	/** Code points of the subset, also its `unicode-range`. */
	readonly ranges: readonly CodePointRange[];
	/** Value of the `unicode-range` descriptor. */
	readonly unicodeRange: string;
	readonly files: readonly FontFile[];
	readonly metrics: FontMetrics;
	readonly source: FontSource;
}

function quoteFamily(family: string): string {
	return `"${family}"`;
}

function stackOf(family: string, fallback: readonly string[]): string {
	return [quoteFamily(family), ...fallback].join(', ');
}

const TERMINAL_FAMILY = 'Courier Prime';
const TERMINAL_FALLBACK = ['"Courier New"', 'Courier', 'monospace'] as const;

/**
 * Terminal text, boot messages and the name: Courier Prime, a typewriter
 * face with bracketed slab serifs and a double-storey `a`. Regular weight
 * only. `swap` shows the text at once in the fallback, whose advance width
 * (Courier New: 1229/2048 em, the generic monospace of most systems: 0.6 em)
 * matches Courier Prime's 1228/2048 em, so the swap does not reflow lines.
 */
export const terminalFont: FontRoleDefinition = {
	role: 'terminal',
	family: TERMINAL_FAMILY,
	fallback: TERMINAL_FALLBACK,
	stack: stackOf(TERMINAL_FAMILY, TERMINAL_FALLBACK),
	display: 'swap',
	ranges: terminalRanges,
	unicodeRange: formatUnicodeRange(terminalRanges),
	files: [
		{
			fileName: 'terminal-courier-prime-400.woff2',
			url: new URL('../files/terminal-courier-prime-400.woff2', import.meta.url).href,
			weight: 400,
			style: 'normal',
		},
	],
	metrics: {
		unitsPerEm: 2048,
		advance: 1228,
		ascender: 1600,
		descender: -700,
		lineGap: 0,
		capHeight: 1187,
		xHeight: 924,
	},
	source: {
		name: 'Courier Prime',
		version: '3.018',
		copyright:
			'Copyright 2015 The Courier Prime Project Authors (https://github.com/quoteunquoteapps/CourierPrime).',
		licence: 'OFL-1.1',
		licenceFile: 'courier-prime-OFL.txt',
	},
};

const RAIN_FAMILY = 'BIZ UDGothic';
const RAIN_FALLBACK = ['monospace'] as const;

/**
 * Digital rain: the half-width katakana of BIZ UDGothic, drawn mirrored by
 * the intro engine. `block` keeps the glyphs hidden rather than drawn in
 * another design while the small file loads; the intro engine loads the face
 * before its first frame.
 */
export const rainFont: FontRoleDefinition = {
	role: 'rain',
	family: RAIN_FAMILY,
	fallback: RAIN_FALLBACK,
	stack: stackOf(RAIN_FAMILY, RAIN_FALLBACK),
	display: 'block',
	ranges: rainRanges,
	unicodeRange: formatUnicodeRange(rainRanges),
	files: [
		{
			fileName: 'rain-biz-udgothic-400.woff2',
			url: new URL('../files/rain-biz-udgothic-400.woff2', import.meta.url).href,
			weight: 400,
			style: 'normal',
		},
	],
	metrics: {
		unitsPerEm: 2048,
		advance: 1024,
		ascender: 1802,
		descender: -246,
		lineGap: 0,
		capHeight: 1567,
		xHeight: 1108,
	},
	source: {
		name: 'BIZ UDGothic',
		version: '1.05',
		copyright:
			'Copyright 2022 The BIZ UDGothic Project Authors (https://github.com/googlefonts/morisawa-biz-ud-gothic)',
		licence: 'OFL-1.1',
		licenceFile: 'biz-udgothic-OFL.txt',
	},
};

const TRACE_FAMILY = 'Kosugi Maru';
const TRACE_FALLBACK = ['monospace'] as const;

/**
 * Traced digits: Kosugi Maru, a rounded sans-serif whose digits, plus sign
 * and space share one advance width. `block` for the same reason as the rain.
 */
export const traceFont: FontRoleDefinition = {
	role: 'trace',
	family: TRACE_FAMILY,
	fallback: TRACE_FALLBACK,
	stack: stackOf(TRACE_FAMILY, TRACE_FALLBACK),
	display: 'block',
	ranges: traceRanges,
	unicodeRange: formatUnicodeRange(traceRanges),
	files: [
		{
			fileName: 'trace-kosugi-maru-400.woff2',
			url: new URL('../files/trace-kosugi-maru-400.woff2', import.meta.url).href,
			weight: 400,
			style: 'normal',
		},
	],
	metrics: {
		unitsPerEm: 1024,
		advance: 512,
		ascender: 901,
		descender: -123,
		lineGap: 0,
		capHeight: 781,
		xHeight: 546,
	},
	source: {
		name: 'Kosugi Maru',
		version: '4.002',
		copyright:
			'Copyright 2010 The Kosugi Maru Project Authors (https://github.com/googlefonts/kosugi-maru)',
		licence: 'Apache-2.0',
		licenceFile: 'kosugi-maru-LICENSE.txt',
	},
};

export const fonts: Readonly<Record<FontRole, FontRoleDefinition>> = {
	terminal: terminalFont,
	rain: rainFont,
	trace: traceFont,
};

/** Every character of the subset, in code point order of its ranges. */
export function charactersOf(font: FontRoleDefinition): string {
	return String.fromCodePoint(...expandRanges(font.ranges));
}

/** Width of a character cell in em. */
export function advanceEm(metrics: FontMetrics): number {
	return metrics.advance / metrics.unitsPerEm;
}

/** Height of a line set with `line-height: normal`, in em. */
export function normalLineHeightEm(metrics: FontMetrics): number {
	return (metrics.ascender - metrics.descender + metrics.lineGap) / metrics.unitsPerEm;
}
