/**
 * Length limit of the intro title: the Title field as typed, or the profile
 * name in capitals when that field is empty. The intro sets the title on one
 * line in a monospace face, where every character takes one cell, with one
 * empty cell between letters and three between words, and shrinks the letters
 * until the line takes at most 90 % of the screen width. A title of n
 * characters, spaces included, takes at most 2n − 1 cells, as a single space
 * between two words becomes three empty cells.
 *
 * On the smallest supported viewport (320 CSS px wide) the line has room for
 * 34 cells with letters of 14 CSS px (`NARROW_FONT_SIZE_PX`, the smallest
 * terminal text): 17 characters make 33 cells, 18 characters 35.
 */

import { countCharacters } from './timeline.ts';

/** Most characters of the intro title, spaces included. */
export const INTRO_TITLE_MAX_CHARACTERS = 17;

/** Characters of an intro title, spaces between words included, without surrounding spaces. */
export function introTitleLength(title: string): number {
	return countCharacters(title.trim());
}
