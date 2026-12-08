/**
 * WCAG 2.3.1 (three flashes or below threshold) applied to the intro.
 *
 * A flash is a pair of opposing changes of at least 10 % of the maximum
 * relative luminance where the darker state is below 0.80. No area larger
 * than 341 × 256 CSS pixels at 1024 × 768 (a quarter of a 10° visual field)
 * may flash more than three times in any one-second period.
 *
 * The intro meets it by construction:
 * - the cycling digits keep a constant colour per cell and change shape
 *   only; their brightest colour has a relative luminance of about 0.136,
 *   so an area could only change by 0.10 if digit strokes switching on and
 *   off covered more than 73 % of it, which no glyph does;
 * - each title letter toggles three times in `LETTER_FLICKER_MS`, at least
 *   120 ms apart, and a letter cell is under 2 % of the reference area;
 * - the tunnel brightness and the final bloom each rise once and fall once.
 * The frame-capture test measures every phase against the same thresholds.
 */
import { paletteRgb, relativeLuminance, scaleRgb } from '../colors.ts';
import { CYCLING_GAIN_MAX } from './trace.ts';

/** Smallest luminance change counted as one half of a flash. */
export const FLASH_LUMINANCE_STEP = 0.1;
/** A change only counts when its darker state is below this luminance. */
export const FLASH_DARK_LIMIT = 0.8;
/** Most flashes allowed in any one-second period. */
export const MAX_FLASHES_PER_SECOND = 3;
/** Reference area and screen of the general flash threshold. */
export const FLASH_AREA_WIDTH = 341;
export const FLASH_AREA_HEIGHT = 256;
export const FLASH_REFERENCE_WIDTH = 1024;
export const FLASH_REFERENCE_HEIGHT = 768;
/** Largest share of an area covered by the strokes of digits, measured on the trace face. */
export const MAX_STROKE_COVERAGE = 0.7;

/** Flash area for a screen of another size: the same fraction of each dimension. */
export function flashAreaFor(width: number, height: number): { width: number; height: number } {
	return {
		width: Math.round((FLASH_AREA_WIDTH / FLASH_REFERENCE_WIDTH) * width),
		height: Math.round((FLASH_AREA_HEIGHT / FLASH_REFERENCE_HEIGHT) * height),
	};
}

/** Relative luminance of the brightest cycling digit colour. */
export function brightestCyclingLuminance(): number {
	return relativeLuminance(scaleRgb(paletteRgb.traceTypical, CYCLING_GAIN_MAX));
}

/**
 * Largest change of mean luminance an area can see when cycling digits
 * change shape: strokes covering at most `MAX_STROKE_COVERAGE` of it switch
 * between the brightest cycling colour and black.
 */
export function cyclingDigitWorstStep(): number {
	return brightestCyclingLuminance() * MAX_STROKE_COVERAGE;
}
