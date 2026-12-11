/**
 * ASCII logos fitted to their screen (`components/AsciiLogo.tsx`).
 *
 * The stylesheet sizes a logo from its columns and rows, the width of a
 * column and the height of a row in `em`, and the output area: it is as wide
 * as the output at most, and as tall as the output less the room the rest of
 * its group takes (its heading and the blank line under it). With the
 * website's own styles these values describe the drawing, so the page shows
 * the logo at its size from the first paint.
 *
 * The browser draws at its layout unit, not at the size the stylesheet
 * computes: Firefox rounds font sizes and the advance of every character to
 * 1/60 px, Chromium rounds line boxes to 1/64 px. A drawing can then pass its
 * room by a fraction of a pixel, which the website's own styles leave in a
 * few cases and user styles in many: they widen the columns (letter or word
 * spacing), heighten the rows (line height) or the heading. Before the output
 * is split, `fitArt` therefore measures each logo as drawn, fractions
 * included, and while it passes its room, by any amount, gives the
 * stylesheet the values it measures (`--ascii-column`, `--ascii-row`,
 * `--ascii-reserve`). A measured column or row only ever grows, so that the
 * logo shrinks; when it no longer grows and the drawing still passes its room,
 * which is rounding, the logo gives up more room each time
 * (`--ascii-inline-reserve`, more `--ascii-reserve`). A logo that fits again
 * goes back to the stylesheet's values. In a page that scrolls instead, where
 * the output can be narrower (a scroll bar beside the document), `fitArtWidth`
 * does the same for the width.
 *
 * Where nothing fits a logo (without scripting, on a page laid out without the
 * application), its box, the image named after the project, scrolls the art
 * when it is too wide. The server renders the box as a Tab stop, since WebKit
 * lets the keyboard scroll only a box that takes focus; once the output is
 * split, `reachScrollingArt` keeps it one only while it scrolls.
 */

import { ASCII_ART_LINE_HEIGHT, COLUMN_WIDTH_EM } from '@jonathan-about/shared/terminal';
import { setTabStop } from './focus.ts';
import { type BlockBox, groupExtent, measureBlocks, outputHeight } from './screens.ts';

/** Value of the `data-block` attribute of an ASCII logo. */
export const ASCII_ART_BLOCK = 'ascii-logo';

/** Width of a column, in `em` of the art, as the client measures it. */
const COLUMN = '--ascii-column';
/** Height of a row, in `em` of the art, as the client measures it. */
const ROW = '--ascii-row';
/** Room the rest of the logo's group takes, in pixels, with what the logo gives up. */
const RESERVE = '--ascii-reserve';
/** Width the logo gives up, in pixels. */
const INLINE_RESERVE = '--ascii-inline-reserve';

/** Properties the client sets on a logo that does not fit with the stylesheet's values. */
const MEASURED_PROPERTIES = [COLUMN, ROW, RESERVE, INLINE_RESERVE] as const;

/**
 * Corrections at most per logo. The room a logo gives up at least doubles
 * with each, from a first excess of at least one layout unit, so that a few
 * overcome what rounding takes back: a font size unit for each column or row.
 */
const MAX_ROUNDS = 12;

/** The drawing of a logo, as the browser lays it out, in CSS pixels. */
interface Drawing {
	/** Width of the drawing: its widest line. */
	readonly width: number;
	readonly height: number;
	/** Width of the art's box, which the drawing must not pass. */
	readonly boxWidth: number;
	readonly fontSize: number;
	/** Font size of the logo's box: the text size, the most the art is drawn at. */
	readonly textSize: number;
}

/** The drawing of `art`, the art of the logo box `logo`. */
function drawingOf(logo: HTMLElement, art: HTMLElement): Drawing {
	const range = document.createRange();
	range.selectNodeContents(art);
	const box = art.getBoundingClientRect();
	return {
		width: range.getBoundingClientRect().width,
		height: box.height,
		boxWidth: box.width,
		fontSize: Number.parseFloat(getComputedStyle(art).fontSize),
		textSize: Number.parseFloat(getComputedStyle(logo).fontSize),
	};
}

/** A number of `value`, or `null` when it is not a finite one. */
function finite(value: string): number | null {
	const number = Number.parseFloat(value);
	return Number.isFinite(number) ? number : null;
}

/** A positive number of the custom property `name` of `element`, or `null`. */
function numberProperty(element: HTMLElement, name: string): number | null {
	const value = finite(getComputedStyle(element).getPropertyValue(name));
	return value !== null && value > 0 ? value : null;
}

/** The number the client has set in the property `name` of `logo`, or `null`. */
function ownNumber(logo: HTMLElement, name: string): number | null {
	return finite(logo.style.getPropertyValue(name));
}

/** Room taken so far, plus at least as much again: what rounding takes back is soon overcome. */
function grow(taken: number, excess: number): number {
	return taken + Math.max(excess, taken);
}

/** What the art of a logo is fitted to. */
interface ArtShape {
	readonly columns: number;
	readonly rows: number;
}

/** The room of a logo on its screen, for its height. */
interface HeightRoom {
	/** Height the art may take, in CSS pixels. */
	readonly room: number;
	/** Height the rest of its group takes, in CSS pixels. */
	readonly reserve: number;
}

/**
 * Corrects the width of `logo`, whose drawing is `excess` pixels wider than
 * its box, at `measured` `em` a column.
 */
function correctWidth(logo: HTMLElement, measured: number, excess: number): void {
	const column = ownNumber(logo, COLUMN) ?? COLUMN_WIDTH_EM;
	if (measured > column) {
		logo.style.setProperty(COLUMN, String(measured));
		return;
	}
	const taken = ownNumber(logo, INLINE_RESERVE) ?? 0;
	logo.style.setProperty(INLINE_RESERVE, `${grow(taken, excess)}px`);
}

/**
 * Corrects the height of `logo`, whose drawing is `excess` pixels taller than
 * `height.room`, at `measured` `em` a row; `art` holds the stylesheet's row.
 */
function correctHeight(
	logo: HTMLElement,
	art: HTMLElement,
	height: HeightRoom,
	measured: number,
	excess: number,
): void {
	const reserve = ownNumber(logo, RESERVE);
	if (reserve === null) {
		logo.style.setProperty(RESERVE, `${height.reserve}px`);
	}
	const row =
		ownNumber(logo, ROW) ?? numberProperty(art, '--ascii-line-height') ?? ASCII_ART_LINE_HEIGHT;
	if (measured > row) {
		logo.style.setProperty(ROW, String(measured));
		return;
	}
	const taken = (reserve ?? height.reserve) - height.reserve;
	logo.style.setProperty(RESERVE, `${height.reserve + grow(taken, excess)}px`);
}

/**
 * Fits the drawing of `art`, the art of the logo box `logo`, to the width of
 * its box and, unless `height` is `null`, to `height.room`.
 */
function fitDrawing(
	logo: HTMLElement,
	art: HTMLElement,
	shape: ArtShape,
	height: HeightRoom | null,
): void {
	for (let round = 0; round <= MAX_ROUNDS; round += 1) {
		const drawing = drawingOf(logo, art);
		const wide = drawing.width - drawing.boxWidth;
		// Below half the text size the stylesheet shrinks a logo no more for its height: the page scrolls.
		const tall =
			height === null || drawing.fontSize <= drawing.textSize / 2
				? 0
				: drawing.height - height.room;
		if ((wide <= 0 && tall <= 0) || round === MAX_ROUNDS || !(drawing.fontSize > 0)) {
			return;
		}
		if (wide > 0) {
			correctWidth(logo, drawing.width / (shape.columns * drawing.fontSize), wide);
		}
		if (height !== null && tall > 0) {
			correctHeight(logo, art, height, drawing.height / (shape.rows * drawing.fontSize), tall);
		}
	}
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

/** The art and the shape of the logo box `logo`, or `null` when it has none. */
function artOf(logo: HTMLElement): { readonly art: HTMLElement; readonly shape: ArtShape } | null {
	const art = logo.querySelector('pre');
	if (art === null) {
		return null;
	}
	const columns = numberProperty(art, '--ascii-columns');
	const rows = numberProperty(art, '--ascii-rows');
	return columns === null || rows === null ? null : { art, shape: { columns, rows } };
}

/**
 * Fits the logo `blocks[index]` of `output` to the output area; every block
 * must be shown.
 */
function fitLogo(output: HTMLElement, blocks: readonly HTMLElement[], index: number): void {
	const logo = blocks[index];
	if (logo === undefined) {
		return;
	}
	for (const property of MEASURED_PROPERTIES) {
		logo.style.removeProperty(property);
	}
	const found = artOf(logo);
	const reserve = reserveOf(measureBlocks(output, blocks), index);
	if (found === null || reserve === null) {
		return;
	}
	fitDrawing(logo, found.art, found.shape, { room: outputHeight(output) - reserve, reserve });
}

/** Fits the ASCII logos among `blocks` to the area of `output`; every block must be shown. */
export function fitArt(output: HTMLElement, blocks: readonly HTMLElement[]): void {
	blocks.forEach((block, index) => {
		if (block.getAttribute('data-block') === ASCII_ART_BLOCK) {
			fitLogo(output, blocks, index);
		}
	});
}

/**
 * Fits the ASCII logos among `blocks` to the width of their box, from the
 * values `fitArt` gave them: in a page that scrolls, whose output can be
 * narrower than the area `fitArt` measured.
 */
export function fitArtWidth(blocks: readonly HTMLElement[]): void {
	for (const block of blocks) {
		const found = block.getAttribute('data-block') === ASCII_ART_BLOCK ? artOf(block) : null;
		if (found !== null) {
			fitDrawing(block, found.art, found.shape, null);
		}
	}
}

/**
 * Whether the logo box `logo` scrolls its art sideways: its drawing is wider
 * than the art's box, by any fraction of a pixel, which `scrollWidth` rounds
 * away; the rounded sizes still count, for what the drawing does not show.
 */
function scrollsArt(logo: HTMLElement): boolean {
	const { overflowX } = getComputedStyle(logo);
	if (overflowX !== 'auto' && overflowX !== 'scroll') {
		return false;
	}
	const art = logo.querySelector('pre');
	const drawing = art === null ? null : drawingOf(logo, art);
	return (
		logo.scrollWidth > logo.clientWidth || (drawing !== null && drawing.width > drawing.boxWidth)
	);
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
