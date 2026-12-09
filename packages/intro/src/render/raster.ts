/**
 * Rasterisation of single glyphs with Canvas 2D, shared by both renderers.
 *
 * A glyph is drawn white on black in a square cell, horizontally centred
 * on its advance and vertically centred on the middle of its cap height,
 * the same anchor the display list uses for every instance.
 */
import type { RingGeometry } from '../sequencer/trace.ts';

/** The part of a Canvas 2D context that drawing and reading back a glyph uses. */
export interface RasterContext
	extends Pick<
		CanvasRenderingContext2D,
		| 'font'
		| 'textAlign'
		| 'textBaseline'
		| 'fillStyle'
		| 'globalCompositeOperation'
		| 'save'
		| 'restore'
		| 'setTransform'
		| 'translate'
		| 'scale'
		| 'fillRect'
		| 'fillText'
	> {
	getImageData(
		sx: number,
		sy: number,
		sw: number,
		sh: number,
	): { readonly data: Uint8ClampedArray };
}

/** Creates a context of `width` × `height` pixels to rasterise glyphs in. */
export type RasterContextFactory = (width: number, height: number) => RasterContext;

export interface GlyphStyle {
	/** CSS font-family stack. */
	readonly stack: string;
	/** Em size in pixels. */
	readonly emPx: number;
	/** Cap height in em, to centre the glyph on the middle of its cap height. */
	readonly capHeightEm: number;
}

/** Creates a canvas with a 2D context that is read back often. */
export function createRasterContext(
	doc: Document,
	width: number,
	height: number,
): CanvasRenderingContext2D {
	const canvas = doc.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext('2d', { willReadFrequently: true });
	if (context === null) {
		throw new Error('Canvas 2D is not available.');
	}
	return context;
}

/** Draws `char` centred in the cell whose top-left corner is (`left`, `top`). */
export function drawGlyph(
	context: RasterContext,
	char: string,
	style: GlyphStyle,
	left: number,
	top: number,
	cellPx: number,
	mirrored: boolean,
): void {
	context.save();
	context.font = `400 ${style.emPx}px ${style.stack}`;
	context.textAlign = 'center';
	context.textBaseline = 'alphabetic';
	const centerX = left + cellPx / 2;
	const baseline = top + cellPx / 2 + (style.capHeightEm * style.emPx) / 2;
	if (mirrored) {
		context.translate(centerX, 0);
		context.scale(-1, 1);
		context.fillText(char, 0, baseline);
	} else {
		context.fillText(char, centerX, baseline);
	}
	context.restore();
}

/** Coverage (0 to 255) of a glyph drawn white on black in a cell of `cellPx`. */
export function rasterizeGlyph(
	context: RasterContext,
	char: string,
	style: GlyphStyle,
	cellPx: number,
	mirrored: boolean,
): Uint8Array {
	context.setTransform(1, 0, 0, 1, 0, 0);
	context.globalCompositeOperation = 'source-over';
	context.fillStyle = '#000000';
	context.fillRect(0, 0, cellPx, cellPx);
	context.fillStyle = '#ffffff';
	drawGlyph(context, char, style, 0, 0, cellPx, mirrored);
	const pixels = context.getImageData(0, 0, cellPx, cellPx).data;
	const coverage = new Uint8Array(cellPx * cellPx);
	for (let index = 0; index < coverage.length; index += 1) {
		coverage[index] = pixels[index * 4] ?? 0;
	}
	return coverage;
}

/** Coverage of a filled rectangle inset by `inset` pixels in a cell of `cellPx`. */
export function solidCoverage(cellPx: number, inset: number): Uint8Array {
	const coverage = new Uint8Array(cellPx * cellPx);
	for (let y = inset; y < cellPx - inset; y += 1) {
		coverage.fill(255, y * cellPx + inset, y * cellPx + cellPx - inset);
	}
	return coverage;
}

/**
 * Measures the ring of a zero glyph from its coverage: the ink bounding box
 * gives the outer half axes, a scan from the centre gives the hole. Lengths
 * are returned in digit heights (cap heights), relative to the cell centre.
 * Returns `null` when the glyph has no hole (a fallback face may lack one).
 */
export function measureRing(
	coverage: Uint8Array,
	cellPx: number,
	style: GlyphStyle,
): RingGeometry | null {
	const ink = (x: number, y: number): boolean => (coverage[y * cellPx + x] ?? 0) >= 128;
	let left = cellPx;
	let right = -1;
	let top = cellPx;
	let bottom = -1;
	for (let y = 0; y < cellPx; y += 1) {
		for (let x = 0; x < cellPx; x += 1) {
			if (ink(x, y)) {
				left = Math.min(left, x);
				right = Math.max(right, x);
				top = Math.min(top, y);
				bottom = Math.max(bottom, y);
			}
		}
	}
	if (right < left || bottom < top) {
		return null;
	}
	const centerX = (left + right + 1) / 2;
	const centerY = (top + bottom + 1) / 2;
	const cx = Math.floor(centerX);
	const cy = Math.floor(centerY);
	if (ink(cx, cy)) {
		return null;
	}
	let holeLeft = cx;
	while (holeLeft > left && !ink(holeLeft - 1, cy)) {
		holeLeft -= 1;
	}
	let holeRight = cx;
	while (holeRight < right && !ink(holeRight + 1, cy)) {
		holeRight += 1;
	}
	let holeTop = cy;
	while (holeTop > top && !ink(cx, holeTop - 1)) {
		holeTop -= 1;
	}
	let holeBottom = cy;
	while (holeBottom < bottom && !ink(cx, holeBottom + 1)) {
		holeBottom += 1;
	}
	if (holeLeft <= left || holeRight >= right || holeTop <= top || holeBottom >= bottom) {
		return null;
	}
	const unit = style.capHeightEm * style.emPx;
	return {
		centerX: (centerX - cellPx / 2) / unit,
		centerY: (centerY - cellPx / 2) / unit,
		holeHalfWidth: (holeRight - holeLeft + 1) / 2 / unit,
		holeHalfHeight: (holeBottom - holeTop + 1) / 2 / unit,
		outerHalfWidth: (right - left + 1) / 2 / unit,
		outerHalfHeight: (bottom - top + 1) / 2 / unit,
	};
}
