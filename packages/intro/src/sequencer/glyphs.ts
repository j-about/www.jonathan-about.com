/**
 * Character sets of the intro. The rain draws half-width katakana mirrored
 * horizontally, digits and a few Latin symbols, all from the rain face
 * subset of `@jonathan-about/fonts`.
 */

/** Half-width katakana from ｦ (U+FF66) to ﾝ (U+FF9D). */
export const RAIN_KATAKANA = String.fromCodePoint(
	...Array.from({ length: 0xff9d - 0xff66 + 1 }, (_, index) => 0xff66 + index),
);
export const RAIN_DIGITS = '0123456789';
export const RAIN_SYMBOLS = ':."=*+-<>|¦';

/** Every rain glyph, in atlas order: katakana, then digits, then symbols. */
export const RAIN_GLYPHS: readonly string[] = Array.from(
	RAIN_KATAKANA + RAIN_DIGITS + RAIN_SYMBOLS,
);
export const RAIN_KATAKANA_COUNT = Array.from(RAIN_KATAKANA).length;
export const RAIN_DIGIT_OFFSET = RAIN_KATAKANA_COUNT;
export const RAIN_SYMBOL_OFFSET = RAIN_KATAKANA_COUNT + RAIN_DIGITS.length;
export const RAIN_SYMBOL_COUNT = Array.from(RAIN_SYMBOLS).length;

/** Whether the rain glyph at `index` is drawn mirrored (the katakana). */
export function isMirroredRainGlyph(index: number): boolean {
	return index < RAIN_KATAKANA_COUNT;
}

/** Share of katakana and of digits among the rain glyphs; the rest are symbols. */
const KATAKANA_SHARE = 74;
const DIGIT_SHARE = 18;

/** Rain glyph index from a 32-bit hash, weighted towards katakana. */
export function rainGlyphFromHash(hash: number): number {
	const bucket = hash % 100;
	const pick = hash >>> 8;
	if (bucket < KATAKANA_SHARE) {
		return pick % RAIN_KATAKANA_COUNT;
	}
	if (bucket < KATAKANA_SHARE + DIGIT_SHARE) {
		return RAIN_DIGIT_OFFSET + (pick % RAIN_DIGITS.length);
	}
	return RAIN_SYMBOL_OFFSET + (pick % RAIN_SYMBOL_COUNT);
}

/** Characters of the trace face drawn by the intro. */
export const TRACE_GLYPHS: readonly string[] = Array.from('0123456789+');
