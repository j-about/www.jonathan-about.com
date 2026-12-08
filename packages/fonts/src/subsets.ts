/**
 * Character sets of the font subsets.
 *
 * Each set lists exactly the code points kept in the corresponding WOFF2
 * file: the build script refuses a source font that lacks one of them, and
 * the tests compare every committed file with its set. The same ranges feed
 * the `unicode-range` descriptors, so a browser never downloads a file for a
 * character the file cannot draw.
 */

/** Inclusive range of Unicode code points. */
export interface CodePointRange {
	readonly first: number;
	readonly last: number;
}

function range(first: number, last: number = first): CodePointRange {
	return { first, last };
}

/**
 * Terminal text, boot messages and the name: Basic Latin, Latin-1
 * Supplement, Latin Extended-A, the rest of Windows-1252, and the general
 * punctuation of English and French text.
 *
 * Courier Prime has no arrows, no box-drawing and no block elements, and three
 * Latin Extended-A letters are absent from it: U+0138 (kra), U+0149 (n
 * preceded by apostrophe, deprecated) and U+017F (long s). Those characters
 * fall back to the next family of the stack.
 */
export const terminalRanges: readonly CodePointRange[] = [
	range(0x0020, 0x007e),
	range(0x00a0, 0x00ff),
	range(0x0100, 0x0137),
	range(0x0139, 0x0148),
	range(0x014a, 0x017e),
	// ƒ, ˆ and ˜ complete Windows-1252.
	range(0x0192),
	range(0x02c6),
	range(0x02dc),
	// Non-breaking hyphen, en and em dashes, quotation marks, daggers, bullet,
	// ellipsis, per mille, primes, single guillemets and fraction slash.
	range(0x2011),
	range(0x2013, 0x2014),
	range(0x2018, 0x201a),
	range(0x201c, 0x201e),
	range(0x2020, 0x2022),
	range(0x2026),
	range(0x2030),
	range(0x2032, 0x2033),
	range(0x2039, 0x203a),
	range(0x2044),
	// Euro sign, trade mark sign and minus sign.
	range(0x20ac),
	range(0x2122),
	range(0x2212),
];

/**
 * Digital rain: the half-width katakana block (with its half-width
 * punctuation and sound marks), the digits and a few Latin symbols:
 * `"`, `*`, `+`, `-`, `.`, `:`, `<`, `=`, `>`, `|` and `¦`.
 */
export const rainRanges: readonly CodePointRange[] = [
	range(0x0022),
	range(0x002a, 0x002b),
	range(0x002d, 0x002e),
	range(0x0030, 0x003a),
	range(0x003c, 0x003e),
	range(0x007c),
	range(0x00a6),
	range(0xff61, 0xff9f),
];

/** Traced digits: space, plus sign and the digits, enough for an international phone number. */
export const traceRanges: readonly CodePointRange[] = [
	range(0x0020),
	range(0x002b),
	range(0x0030, 0x0039),
];

function hex(codePoint: number): string {
	return codePoint.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Formats ranges as the value of a CSS `unicode-range` descriptor, for example
 * `U+0020-007E, U+00A0`. Ranges are sorted, and overlapping or adjacent ranges
 * are merged.
 */
export function formatUnicodeRange(ranges: readonly CodePointRange[]): string {
	const merged: { first: number; last: number }[] = [];
	for (const { first, last } of [...ranges].sort((a, b) => a.first - b.first)) {
		const previous = merged.at(-1);
		if (previous !== undefined && first <= previous.last + 1) {
			previous.last = Math.max(previous.last, last);
		} else {
			merged.push({ first, last });
		}
	}
	return merged
		.map(({ first, last }) => (first === last ? `U+${hex(first)}` : `U+${hex(first)}-${hex(last)}`))
		.join(', ');
}

/** Lists every code point of the ranges, in the order of the ranges. */
export function expandRanges(ranges: readonly CodePointRange[]): number[] {
	const codePoints: number[] = [];
	for (const { first, last } of ranges) {
		for (let codePoint = first; codePoint <= last; codePoint += 1) {
			codePoints.push(codePoint);
		}
	}
	return codePoints;
}
