/**
 * ASCII logos fitted to their screen (`components/AsciiLogo.tsx`).
 *
 * The stylesheet sizes a logo from its columns and rows, the width of a
 * column and the height of a row in `em`, and the output area: it is as wide
 * as the output at most, and as tall as the output less the room the rest of
 * its group takes (its heading and the blank line under it). With the
 * website's own styles these values are exact, so the page shows the logo at
 * its size from the first paint.
 *
 * User styles can widen the columns (letter or word spacing), heighten the
 * rows (line height) or the heading. Before the output is split, `fitArt`
 * checks each logo as laid out and, when it overflows, gives the stylesheet
 * the values it measures instead (`--ascii-column`, `--ascii-row`,
 * `--ascii-reserve`), a few times when spacing in pixels makes them depend on
 * the font size. A logo that fits again goes back to the stylesheet's values.
 *
 * Where nothing fits a logo (without scripting, on a page laid out without the
 * application), its box, the image named after the project, scrolls the art
 * when it is too wide. The server renders the box as a Tab stop, since WebKit
 * lets the keyboard scroll only a box that takes focus; once the output is
 * split, `reachScrollingArt` keeps it one only while it scrolls.
 */

import { setTabStop } from './focus.ts';
import { type BlockBox, groupExtent, measureBlocks } from './screens.ts';

/** Value of the `data-block` attribute of an ASCII logo. */
export const ASCII_ART_BLOCK = 'ascii-logo';

/** Properties the client sets on a logo that does not fit with the stylesheet's values. */
const MEASURED_PROPERTIES = ['--ascii-column', '--ascii-row', '--ascii-reserve'] as const;

/** Tolerance of measurements, in CSS pixels, for sub-pixel layout. */
const EPSILON = 0.5;

/** Corrections at most per logo: spacing in pixels changes the measures with the font size. */
const MAX_ROUNDS = 3;

interface ArtSize {
	readonly width: number;
	readonly height: number;
	readonly fontSize: number;
}

/** Size of the drawing of `art` and its font size, in CSS pixels. */
function artSize(art: HTMLElement): ArtSize {
	const range = document.createRange();
	range.selectNodeContents(art);
	return {
		width: range.getBoundingClientRect().width,
		height: art.getBoundingClientRect().height,
		fontSize: Number.parseFloat(getComputedStyle(art).fontSize),
	};
}

/** A positive number of the custom property `name` of `element`, or `null`. */
function numberProperty(element: HTMLElement, name: string): number | null {
	const value = Number.parseFloat(getComputedStyle(element).getPropertyValue(name));
	return Number.isFinite(value) && value > 0 ? value : null;
}

/** Room the other blocks of the logo's group take on its screen, in CSS pixels. */
function reserveOf(boxes: readonly BlockBox[], index: number): number | null {
	const extent = groupExtent(boxes, index);
	const box = boxes[index];
	if (extent === null || box === undefined) {
		return null;
	}
	return extent.height - (box.bottom - box.top);
}

/**
 * Fits the logo `blocks[index]` of `output` to the output area; every block
 * must be shown.
 */
function fitLogo(output: HTMLElement, blocks: readonly HTMLElement[], index: number): void {
	const logo = blocks[index];
	const art = logo?.querySelector('pre');
	if (logo === undefined || art === null || art === undefined) {
		return;
	}
	for (const property of MEASURED_PROPERTIES) {
		logo.style.removeProperty(property);
	}
	const columns = numberProperty(art, '--ascii-columns');
	const rows = numberProperty(art, '--ascii-rows');
	const reserve = reserveOf(measureBlocks(output, blocks), index);
	if (columns === null || rows === null || reserve === null) {
		return;
	}
	const room = output.clientHeight - reserve;
	let previous: number | null = null;
	for (let round = 0; round < MAX_ROUNDS; round += 1) {
		const size = artSize(art);
		const fits =
			size.width <= art.getBoundingClientRect().width + EPSILON && size.height <= room + EPSILON;
		if (fits || size.fontSize === previous || !(size.fontSize > 0)) {
			return;
		}
		previous = size.fontSize;
		logo.style.setProperty('--ascii-column', String(size.width / (columns * size.fontSize)));
		logo.style.setProperty('--ascii-row', String(size.height / (rows * size.fontSize)));
		logo.style.setProperty('--ascii-reserve', `${reserve}px`);
	}
}

/** Fits the ASCII logos among `blocks` to the area of `output`; every block must be shown. */
export function fitArt(output: HTMLElement, blocks: readonly HTMLElement[]): void {
	blocks.forEach((block, index) => {
		if (block.getAttribute('data-block') === ASCII_ART_BLOCK) {
			fitLogo(output, blocks, index);
		}
	});
}

/** Whether the logo box `logo` scrolls its art sideways. */
function scrollsArt(logo: HTMLElement): boolean {
	const { overflowX } = getComputedStyle(logo);
	return (overflowX === 'auto' || overflowX === 'scroll') && logo.scrollWidth > logo.clientWidth;
}

/**
 * Makes each logo among `blocks` a Tab stop while its box scrolls the art, and
 * takes the others out of the Tab order (`setTabStop`); every block must be
 * shown, in the layout of the split.
 */
export function reachScrollingArt(blocks: readonly HTMLElement[]): void {
	for (const block of blocks) {
		if (block.getAttribute('data-block') === ASCII_ART_BLOCK) {
			setTabStop(block, scrollsArt(block));
		}
	}
}
