/**
 * Signed-distance-field glyph atlas of the WebGL renderer, generated at
 * runtime from the faces of `@jonathan-about/fonts`.
 *
 * Small cells hold the rain glyphs (katakana mirrored), the terminal
 * characters and a filled block for the cursor; large cells hold the trace
 * characters, which are drawn up to more than half the screen height. Each
 * glyph is centred in its cell on the middle of its cap height.
 *
 * The atlas is built in steps of one cell each (rasterising the glyph,
 * computing its distance field and copying it into the shared texel array),
 * so that the build can run in time slices (see `time-slicing.ts`). The
 * layout of the cells is fixed before the first step, and every step writes
 * only its own cell.
 */
import { rainFont, terminalFont, traceFont } from '@jonathan-about/fonts';
import type { ResolvedContent } from '../../content.ts';
import { isMirroredRainGlyph, RAIN_GLYPHS } from '../../sequencer/glyphs.ts';
import type { RingGeometry } from '../../sequencer/trace.ts';
import { CAP_HEIGHT_EM } from '../display-list.ts';
import {
	type GlyphStyle,
	measureRing,
	type RasterContextFactory,
	rasterizeGlyph,
	solidCoverage,
} from '../raster.ts';
import { computeSdf } from '../sdf.ts';

const ATLAS_WIDTH = 2048;
const SMALL_CELL = 64;
const SMALL_EM = 42;
const SMALL_RADIUS = 16;
const LARGE_CELL = 192;
const LARGE_EM = 124;
const LARGE_RADIUS = 40;
/** Inset of the cursor block in its cell, leaving room for its glow. */
export const SOLID_INSET = 14;

export interface AtlasEntry {
	readonly u0: number;
	readonly v0: number;
	readonly u1: number;
	readonly v1: number;
	/** Quad size per em of the instance (cell size divided by the rasterised em). */
	readonly cellPerEm: number;
}

export interface GlyphAtlas {
	readonly width: number;
	readonly height: number;
	/** One byte per texel: the distance field. */
	readonly data: Uint8Array;
	readonly rain: readonly AtlasEntry[];
	readonly terminal: readonly AtlasEntry[];
	readonly trace: readonly AtlasEntry[];
	readonly solid: AtlasEntry;
	/** Quad size per unit of rectangle size for the solid block. */
	readonly solidCellPerUnit: number;
	/** Ring of the trace zero, measured, or `null` when the glyph has no hole. */
	readonly ring: RingGeometry | null;
}

interface Placement {
	readonly x: number;
	readonly y: number;
	readonly cell: number;
}

/**
 * Steps that build the atlas of every glyph the content needs, one cell per
 * step; the last step returns the atlas. `createContext` provides the two
 * canvases the glyphs are rasterised in, one per cell size.
 */
export function* glyphAtlasSteps(
	createContext: RasterContextFactory,
	resolved: ResolvedContent,
): Generator<void, GlyphAtlas, undefined> {
	const smallCount = RAIN_GLYPHS.length + resolved.terminalCharacters.length + 1;
	const smallPerRow = Math.floor(ATLAS_WIDTH / SMALL_CELL);
	const largePerRow = Math.floor(ATLAS_WIDTH / LARGE_CELL);
	const smallRows = Math.ceil(smallCount / smallPerRow);
	const largeRows = Math.ceil(resolved.traceCharacters.length / largePerRow);
	const height = smallRows * SMALL_CELL + largeRows * LARGE_CELL;
	const data = new Uint8Array(ATLAS_WIDTH * height);

	let smallIndex = 0;
	const nextSmall = (): Placement => {
		const placement = {
			x: (smallIndex % smallPerRow) * SMALL_CELL,
			y: Math.floor(smallIndex / smallPerRow) * SMALL_CELL,
			cell: SMALL_CELL,
		};
		smallIndex += 1;
		return placement;
	};
	let largeIndex = 0;
	const nextLarge = (): Placement => {
		const placement = {
			x: (largeIndex % largePerRow) * LARGE_CELL,
			y: smallRows * SMALL_CELL + Math.floor(largeIndex / largePerRow) * LARGE_CELL,
			cell: LARGE_CELL,
		};
		largeIndex += 1;
		return placement;
	};

	const write = (placement: Placement, field: Uint8Array, emPx: number): AtlasEntry => {
		for (let row = 0; row < placement.cell; row += 1) {
			data.set(
				field.subarray(row * placement.cell, (row + 1) * placement.cell),
				(placement.y + row) * ATLAS_WIDTH + placement.x,
			);
		}
		return {
			u0: placement.x / ATLAS_WIDTH,
			v0: placement.y / height,
			u1: (placement.x + placement.cell) / ATLAS_WIDTH,
			v1: (placement.y + placement.cell) / height,
			cellPerEm: placement.cell / emPx,
		};
	};

	const small = createContext(SMALL_CELL, SMALL_CELL);
	const rainStyle: GlyphStyle = {
		stack: rainFont.stack,
		emPx: SMALL_EM,
		capHeightEm: CAP_HEIGHT_EM.rain,
	};
	const rain: AtlasEntry[] = [];
	for (const [index, char] of RAIN_GLYPHS.entries()) {
		const coverage = rasterizeGlyph(small, char, rainStyle, SMALL_CELL, isMirroredRainGlyph(index));
		rain.push(
			write(nextSmall(), computeSdf(coverage, SMALL_CELL, SMALL_CELL, SMALL_RADIUS), SMALL_EM),
		);
		yield;
	}
	const terminalStyle: GlyphStyle = {
		stack: terminalFont.stack,
		emPx: SMALL_EM,
		capHeightEm: CAP_HEIGHT_EM.terminal,
	};
	const terminal: AtlasEntry[] = [];
	for (const char of resolved.terminalCharacters) {
		const coverage = rasterizeGlyph(small, char, terminalStyle, SMALL_CELL, false);
		terminal.push(
			write(nextSmall(), computeSdf(coverage, SMALL_CELL, SMALL_CELL, SMALL_RADIUS), SMALL_EM),
		);
		yield;
	}
	const solidField = computeSdf(
		solidCoverage(SMALL_CELL, SOLID_INSET),
		SMALL_CELL,
		SMALL_CELL,
		SMALL_RADIUS,
	);
	const solid = write(nextSmall(), solidField, 1);
	yield;

	const large = createContext(LARGE_CELL, LARGE_CELL);
	const traceStyle: GlyphStyle = {
		stack: traceFont.stack,
		emPx: LARGE_EM,
		capHeightEm: CAP_HEIGHT_EM.trace,
	};
	let ring: RingGeometry | null = null;
	const trace: AtlasEntry[] = [];
	for (const char of resolved.traceCharacters) {
		const coverage = rasterizeGlyph(large, char, traceStyle, LARGE_CELL, false);
		if (char === '0') {
			ring = measureRing(coverage, LARGE_CELL, traceStyle);
		}
		trace.push(
			write(nextLarge(), computeSdf(coverage, LARGE_CELL, LARGE_CELL, LARGE_RADIUS), LARGE_EM),
		);
		yield;
	}

	return {
		width: ATLAS_WIDTH,
		height,
		data,
		rain,
		terminal,
		trace,
		solid,
		solidCellPerUnit: SMALL_CELL / (SMALL_CELL - 2 * SOLID_INSET),
		ring,
	};
}
