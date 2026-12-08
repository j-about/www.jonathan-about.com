/**
 * Dimensions and colours of the terminal, shared by the website, which lays
 * the terminal out, and the Studio extensions, which preview content as the
 * website shows it.
 */

/** Smallest viewport the website supports, in CSS pixels. */
export const SMALLEST_VIEWPORT = { width: 320, height: 568 } as const;

/**
 * Columns of terminal text available on the smallest viewport. Content wider
 * than this (an ASCII logo, for example) is scaled down on that viewport.
 */
export const SMALLEST_VIEWPORT_COLUMNS = 36;

/** Colours of the terminal after the intro, sampled from the reference. */
export const TERMINAL_COLOURS = {
	background: '#000000',
	/** Stroke core of the terminal text. */
	text: '#79FDAD',
	/** Halo of the phosphor glow around the text. */
	glow: '#3EB15D',
	/** Block cursor. */
	cursor: '#B2F7D9',
} as const;
