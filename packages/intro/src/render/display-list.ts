/**
 * Renderer-agnostic composition of one frame.
 *
 * The composer evaluates the plan at a time and writes a display list:
 * glyph instances (position, size, glyph, colour, glow) in preallocated
 * typed arrays, plus the parameters of the full-screen effects (aperture
 * grille, tunnel, cross-fade glow, bloom) and the opacity of the layer. The
 * WebGL and Canvas 2D renderers only rasterise that list, so both draw the
 * same frame.
 */

import { rainFont, terminalFont, traceFont } from '@jonathan-about/fonts';
import { paletteRgb, type Rgb } from '../colors.ts';
import { TRACE_BLOCK_COLUMNS, TRACE_COLUMN_PITCH, TRACE_ROW_PITCH } from '../layout.ts';
import { type BloomState, createBloomState, writeBloom } from '../sequencer/bloom.ts';
import { lerp, progress, smoothstep } from '../sequencer/math.ts';
import { PHASE_DONE, phaseAt } from '../sequencer/phase.ts';
import type { IntroPlan } from '../sequencer/plan.ts';
import {
	createRainCell,
	createRainColumnState,
	RAIN_HEAD,
	RAIN_NONE,
	rainCellAt,
	rainFade,
	writeRainColumn,
} from '../sequencer/rain.ts';
import { createTerminalState, writeTerminalState } from '../sequencer/terminal.ts';
import {
	LETTER_HIDDEN,
	LETTER_SHOWN,
	letterStateAt,
	residualGlyph,
	residualIntensity,
} from '../sequencer/title.ts';
import {
	columnX,
	createDiveState,
	createTraceCamera,
	cyclingDigit,
	cyclingGain,
	type DiveState,
	numberCharBrightness,
	rowY,
	shotAt,
	type TraceCamera,
	writeCloseUpCamera,
	writeDive,
	writeGridCamera,
} from '../sequencer/trace.ts';

export const KIND_RAIN = 0;
export const KIND_TERMINAL = 1;
export const KIND_TRACE = 2;
/** A filled rectangle (the block cursor): `w` and `h` are its size rather than an em size. */
export const KIND_SOLID = 3;
export type InstanceKind =
	| typeof KIND_RAIN
	| typeof KIND_TERMINAL
	| typeof KIND_TRACE
	| typeof KIND_SOLID;

/** Floats per instance in `color` and `glow`. */
export const COLOR_STRIDE = 4;

/** Cap height of each face in em: instances are centred on the middle of the cap height. */
export const CAP_HEIGHT_EM = {
	rain: rainFont.metrics.capHeight / rainFont.metrics.unitsPerEm,
	terminal: terminalFont.metrics.capHeight / terminalFont.metrics.unitsPerEm,
	trace: traceFont.metrics.capHeight / traceFont.metrics.unitsPerEm,
} as const;

/** Aperture grille period, in digit heights: one red, green and blue phosphor stripe each. */
const GRILLE_TRIAD = 1 / 14;
/** Triad width on screen, in CSS pixels, over which the grille becomes visible. */
const GRILLE_VISIBLE_FROM_PX = 5;
const GRILLE_VISIBLE_TO_PX = 12;
/** Triad width over which the grille fades out again, as the dive enlarges it past the screen. */
const GRILLE_HIDDEN_FROM_PX = 48;
const GRILLE_HIDDEN_TO_PX = 140;
/** Dive progress over which the number fades out as the camera passes through the ring. */
const DIVE_NUMBER_FADE_FROM = 0.45;
const DIVE_NUMBER_FADE_TO = 0.9;
/** Largest offset of the red and blue channels (RGB fringing), in CSS pixels. */
const MAX_FRINGE_PX = 3;
/** Glow strengths. */
const GLOW_HEAD = 1;
const GLOW_TRAIL = 0.35;
const GLOW_TEXT = 1;
const GLOW_CURSOR = 0.6;
const GLOW_GRID = 0.2;
const GLOW_NUMBER = 0.8;

export interface GridEffect {
	/** Strength of the aperture grille, 0 to 1. */
	amount: number;
	/** Width of one red-green-blue triad, in CSS pixels. */
	triadPx: number;
	/** Screen x of a triad boundary, so that the stripes move with the digits. */
	originX: number;
	/** Offset of the red and blue channels, in CSS pixels. */
	fringePx: number;
}

export interface DisplayList {
	readonly capacity: number;
	count: number;
	/** Centre of each instance (middle of the cap height for glyphs). */
	readonly x: Float32Array;
	readonly y: Float32Array;
	/** Em size of a glyph; for `KIND_SOLID`, the width and height of the rectangle. */
	readonly w: Float32Array;
	readonly h: Float32Array;
	readonly kind: Uint8Array;
	/** Index of the glyph in the character set of its kind. */
	readonly glyph: Uint16Array;
	/** Core colour (sRGB) and intensity. */
	readonly color: Float32Array;
	/** Glow colour (sRGB) and strength. */
	readonly glow: Float32Array;
	readonly grille: GridEffect;
	/** Phase 8 tunnel (WebGL) or `null` when not drawn. */
	tunnel: DiveState | null;
	/** Intensity of the soft glow that replaces the tunnel in the cross-fade (Canvas 2D). */
	fadeGlow: number;
	/** Phase 10 light, or `null` when not drawn. */
	bloom: BloomState | null;
	/** Opacity of the whole intro layer. */
	layerOpacity: number;
	/** Phase shown, or 0 before the first phase. */
	phase: number;
}

export function createDisplayList(capacity: number): DisplayList {
	return {
		capacity,
		count: 0,
		x: new Float32Array(capacity),
		y: new Float32Array(capacity),
		w: new Float32Array(capacity),
		h: new Float32Array(capacity),
		kind: new Uint8Array(capacity),
		glyph: new Uint16Array(capacity),
		color: new Float32Array(capacity * COLOR_STRIDE),
		glow: new Float32Array(capacity * COLOR_STRIDE),
		grille: { amount: 0, triadPx: 1, originX: 0, fringePx: 0 },
		tunnel: null,
		fadeGlow: 0,
		bloom: null,
		layerOpacity: 1,
		phase: 0,
	};
}

/** Instances a plan can need in one frame. */
export function displayListCapacity(plan: IntroPlan): number {
	const { layout, resolved } = plan;
	const rainCells = layout.rain.columns * layout.rain.rows;
	const gridCells = layout.trace.gridColumns * layout.trace.gridRows;
	const messageChars = Math.max(0, ...layout.terminal.messages.map((message) => message.length));
	return (
		Math.max(rainCells + resolved.titleLetterCount, gridCells + resolved.numberChars.length) +
		messageChars +
		1
	);
}

/** Trail colour stops, from the tail end (level 0) to just behind the head (level 1). */
const TRAIL_STOPS: readonly { readonly level: number; readonly color: Rgb }[] = [
	{ level: 0, color: paletteRgb.rainTailDim },
	{ level: 0.15, color: paletteRgb.rainTailDim },
	{ level: 0.45, color: paletteRgb.rainTailBright },
	{ level: 0.8, color: paletteRgb.rainTrail },
	{ level: 1, color: paletteRgb.rainBright },
];

/** Writes the trail colour at `level` into `target` at `offset`. */
export function trailColor(level: number, target: Float32Array, offset: number): void {
	let index = 1;
	while (index < TRAIL_STOPS.length - 1 && level > (TRAIL_STOPS[index]?.level ?? 1)) {
		index += 1;
	}
	const lower = TRAIL_STOPS[index - 1] ?? TRAIL_STOPS[0];
	const upper = TRAIL_STOPS[index] ?? lower;
	if (lower === undefined || upper === undefined) {
		return;
	}
	const amount = progress(lower.level, upper.level, level);
	target[offset] = lerp(lower.color.r, upper.color.r, amount);
	target[offset + 1] = lerp(lower.color.g, upper.color.g, amount);
	target[offset + 2] = lerp(lower.color.b, upper.color.b, amount);
}

/** Composition options that differ between renderers. */
export interface ComposeOptions {
	/** Draw the phase 8 dive and tunnel (WebGL); otherwise cross-fade the close-up to a glow. */
	readonly dive: boolean;
}

export class FrameComposer {
	readonly plan: IntroPlan;
	readonly #options: ComposeOptions;
	readonly #column = createRainColumnState();
	readonly #cell = createRainCell();
	readonly #terminal = createTerminalState();
	readonly #camera: TraceCamera = createTraceCamera();
	readonly #dive: DiveState = createDiveState();
	readonly #bloom: BloomState = createBloomState();
	/** Terminal glyph index of each title letter and of each character of each message. */
	readonly #titleGlyphs: Uint16Array;
	readonly #messageGlyphs: readonly Uint16Array[];
	/** Trace glyph index of each character of the number, or -1 for spaces. */
	readonly #numberGlyphs: Int32Array;
	/** Rain cells under the title letters (index `column * rows + row`), masked in phase 3. */
	readonly #letterCells: Uint8Array;
	/** Camera written by the cross-fade, whose framing is not drawn. */
	readonly #scratchCamera: TraceCamera = createTraceCamera();

	constructor(plan: IntroPlan, options: ComposeOptions) {
		this.plan = plan;
		this.#options = options;
		const terminalIndex = new Map(
			plan.resolved.terminalCharacters.map((char, index) => [char, index] as const),
		);
		const traceIndex = new Map(
			plan.resolved.traceCharacters.map((char, index) => [char, index] as const),
		);
		const glyphOf = (char: string): number => terminalIndex.get(char) ?? 0;
		this.#titleGlyphs = Uint16Array.from(plan.layout.title.letters, (letter) =>
			glyphOf(letter.char),
		);
		this.#messageGlyphs = plan.resolved.content.timing.bootMessages.map((message) =>
			Uint16Array.from(Array.from(message.text), (char) => (char === ' ' ? 0 : glyphOf(char))),
		);
		this.#numberGlyphs = Int32Array.from(plan.resolved.numberChars, (char) =>
			char.trim() === '' ? -1 : (traceIndex.get(char) ?? -1),
		);
		const rows = plan.layout.rain.rows;
		this.#letterCells = new Uint8Array(plan.layout.rain.columns * rows);
		for (const letter of plan.layout.title.letters) {
			this.#letterCells[letter.rainColumn * rows + letter.rainRow] = 1;
		}
	}

	/** Writes the frame at `timeMs` into `list`. */
	compose(timeMs: number, list: DisplayList): void {
		const phase = phaseAt(this.plan.resolved.timeline, timeMs);
		list.count = 0;
		list.grille.amount = 0;
		list.grille.fringePx = 0;
		list.tunnel = null;
		list.fadeGlow = 0;
		list.bloom = null;
		list.layerOpacity = phase === PHASE_DONE ? 0 : 1;
		list.phase = phase;
		switch (phase) {
			case 1:
			case 2:
				this.#composeRain(timeMs, list, false);
				break;
			case 3:
				this.#composeRain(timeMs, list, true);
				this.#composeTitle(timeMs, list);
				break;
			case 4:
			case 5:
				this.#composeTerminal(timeMs, list);
				break;
			case 6:
				writeGridCamera(this.plan.trace, timeMs, this.#camera);
				this.#composeGrid(timeMs, list, shotAt(this.plan.trace, timeMs));
				this.#composeNumber(timeMs, list, 1);
				this.#composeGrille(list);
				break;
			case 7:
				writeCloseUpCamera(this.plan.trace, timeMs, this.#camera);
				this.#composeGrid(timeMs, list, this.plan.trace.shotCyclePeriod.length - 1);
				this.#composeNumber(timeMs, list, 1);
				this.#composeGrille(list);
				break;
			case 8:
				this.#composeDive(timeMs, list);
				break;
			case 9:
				break;
			case 10:
				writeBloom(
					this.plan.bloom,
					this.plan.layout.width,
					this.plan.layout.height,
					timeMs,
					this.#bloom,
				);
				list.bloom = this.#bloom;
				list.layerOpacity = this.#bloom.layerOpacity;
				break;
		}
	}

	#push(
		list: DisplayList,
		kind: InstanceKind,
		glyph: number,
		x: number,
		y: number,
		w: number,
		h: number,
	): number {
		if (list.count >= list.capacity) {
			return -1;
		}
		const index = list.count;
		list.kind[index] = kind;
		list.glyph[index] = glyph;
		list.x[index] = x;
		list.y[index] = y;
		list.w[index] = w;
		list.h[index] = h;
		list.count += 1;
		return index;
	}

	#paint(
		list: DisplayList,
		index: number,
		core: Rgb,
		intensity: number,
		glow: Rgb,
		glowStrength: number,
	): void {
		const offset = index * COLOR_STRIDE;
		list.color[offset] = core.r;
		list.color[offset + 1] = core.g;
		list.color[offset + 2] = core.b;
		list.color[offset + 3] = intensity;
		list.glow[offset] = glow.r;
		list.glow[offset + 1] = glow.g;
		list.glow[offset + 2] = glow.b;
		list.glow[offset + 3] = glowStrength;
	}

	#composeRain(timeMs: number, list: DisplayList, maskTitle: boolean): void {
		const { rain: plan } = this.plan;
		const layout = this.plan.layout.rain;
		const fade = rainFade(plan, timeMs);
		if (fade <= 0) {
			return;
		}
		const column = this.#column;
		const cell = this.#cell;
		for (let c = 0; c < plan.columns; c += 1) {
			writeRainColumn(plan, c, timeMs, column);
			if (column.count === 0) {
				continue;
			}
			const x = layout.firstColumnX + c * layout.columnPitch;
			for (let row = 0; row < plan.rows; row += 1) {
				rainCellAt(plan, column, c, row, timeMs, fade, cell);
				if (cell.kind === RAIN_NONE) {
					continue;
				}
				if (maskTitle && this.#letterCells[c * plan.rows + row] === 1) {
					continue;
				}
				const index = this.#push(
					list,
					KIND_RAIN,
					cell.glyph,
					x,
					(row + 0.5) * layout.cellHeight,
					layout.glyphEm,
					layout.glyphEm,
				);
				if (index < 0) {
					return;
				}
				const offset = index * COLOR_STRIDE;
				if (cell.kind === RAIN_HEAD) {
					this.#paint(
						list,
						index,
						paletteRgb.rainHeadCore,
						cell.intensity,
						paletteRgb.rainHead,
						GLOW_HEAD,
					);
				} else {
					trailColor(cell.level, list.color, offset);
					list.color[offset + 3] = cell.intensity * smoothstep(0, 0.15, cell.level);
					list.glow[offset] = list.color[offset] ?? 0;
					list.glow[offset + 1] = list.color[offset + 1] ?? 0;
					list.glow[offset + 2] = list.color[offset + 2] ?? 0;
					list.glow[offset + 3] = GLOW_TRAIL;
				}
			}
		}
	}

	#composeTitle(timeMs: number, list: DisplayList): void {
		const { title } = this.plan;
		const layout = this.plan.layout.title;
		const residual = residualIntensity(title, timeMs);
		const rainEm = this.plan.layout.rain.glyphEm;
		for (let letter = 0; letter < layout.letters.length; letter += 1) {
			const cell = layout.letters[letter];
			if (cell === undefined) {
				continue;
			}
			const state = letterStateAt(title, letter, timeMs);
			if (state === LETTER_HIDDEN) {
				continue;
			}
			if (state === LETTER_SHOWN) {
				const index = this.#push(
					list,
					KIND_TERMINAL,
					this.#titleGlyphs[letter] ?? 0,
					cell.x,
					cell.y,
					layout.em,
					layout.em,
				);
				if (index >= 0) {
					this.#paint(list, index, paletteRgb.terminalCore, 1, paletteRgb.terminalGlow, GLOW_TEXT);
				}
				continue;
			}
			const glyph = residualGlyph(title, letter, timeMs);
			const index = this.#push(list, KIND_RAIN, glyph, cell.x, cell.y, rainEm, rainEm);
			if (index >= 0) {
				const offset = index * COLOR_STRIDE;
				trailColor(0.85, list.color, offset);
				list.color[offset + 3] = residual;
				list.glow[offset] = list.color[offset] ?? 0;
				list.glow[offset + 1] = list.color[offset + 1] ?? 0;
				list.glow[offset + 2] = list.color[offset + 2] ?? 0;
				list.glow[offset + 3] = GLOW_TRAIL;
			}
		}
	}

	#composeTerminal(timeMs: number, list: DisplayList): void {
		const layout = this.plan.layout.terminal;
		const state = this.#terminal;
		writeTerminalState(this.plan.terminal, timeMs, state);
		if (!state.active) {
			return;
		}
		const middle = layout.fontSize * CAP_HEIGHT_EM.terminal * 0.5;
		const baselineOffset = layout.fontSize * 0.95;
		let cursorLine = 0;
		let cursorColumn = 0;
		const message = state.message >= 0 ? layout.messages[state.message] : undefined;
		const glyphs = state.message >= 0 ? this.#messageGlyphs[state.message] : undefined;
		if (message !== undefined && glyphs !== undefined) {
			const text = this.plan.resolved.content.timing.bootMessages[state.message]?.text ?? '';
			for (let char = 0; char < state.typed; char += 1) {
				const line = message.charLine[char] ?? 0;
				const column = message.charColumn[char] ?? 0;
				cursorLine = line;
				cursorColumn = column + 1;
				if (text.charCodeAt(char) === 32) {
					continue;
				}
				const index = this.#push(
					list,
					KIND_TERMINAL,
					glyphs[char] ?? 0,
					layout.originX + (column + 0.5) * layout.advance,
					layout.originY + line * layout.lineHeight + baselineOffset - middle,
					layout.fontSize,
					layout.fontSize,
				);
				if (index >= 0) {
					this.#paint(list, index, paletteRgb.terminalCore, 1, paletteRgb.terminalGlow, GLOW_TEXT);
				}
			}
		}
		if (state.cursorVisible) {
			const height = layout.fontSize * 1.02;
			const index = this.#push(
				list,
				KIND_SOLID,
				0,
				layout.originX + (cursorColumn + 0.5) * layout.advance,
				layout.originY + cursorLine * layout.lineHeight + baselineOffset - height * 0.4,
				layout.advance * 0.92,
				height,
			);
			if (index >= 0) {
				this.#paint(list, index, paletteRgb.cursor, 1, paletteRgb.terminalGlow, GLOW_CURSOR);
			}
		}
	}

	/** Screen x of world x under the current camera. */
	#screenX(worldX: number): number {
		const camera = this.#camera;
		return camera.targetX + (worldX - this.plan.trace.layout.targetX) * camera.scale;
	}

	#screenY(worldY: number): number {
		const camera = this.#camera;
		return camera.targetY + (worldY - this.plan.trace.layout.targetY) * camera.scale;
	}

	#composeGrid(timeMs: number, list: DisplayList, shot: number): void {
		const trace = this.plan.trace;
		const layout = trace.layout;
		const camera = this.#camera;
		const scale = camera.scale;
		const width = this.plan.layout.width;
		const height = this.plan.layout.height;
		const em = layout.em * scale;
		const margin = em;
		const blockWidth = TRACE_BLOCK_COLUMNS * TRACE_COLUMN_PITCH + camera.blockGap;
		const leftWorld = layout.targetX + (0 - margin - camera.targetX) / scale;
		const rightWorld = layout.targetX + (width + margin - camera.targetX) / scale;
		const firstBlock = Math.floor((leftWorld - layout.targetX) / blockWidth) - 1;
		const lastBlock = Math.ceil((rightWorld - layout.targetX) / blockWidth) + 1;
		const firstColumn = Math.max(layout.firstColumn, firstBlock * TRACE_BLOCK_COLUMNS);
		const lastColumn = Math.min(
			layout.firstColumn + layout.gridColumns - 1,
			lastBlock * TRACE_BLOCK_COLUMNS + TRACE_BLOCK_COLUMNS - 1,
		);
		const topWorld = layout.targetY + (0 - margin - camera.targetY) / scale;
		const bottomWorld = layout.targetY + (height + margin - camera.targetY) / scale;
		const firstRow = Math.max(0, Math.floor((topWorld - layout.firstRowY) / TRACE_ROW_PITCH));
		const lastRow = Math.min(
			layout.gridRows - 1,
			Math.ceil((bottomWorld - layout.firstRowY) / TRACE_ROW_PITCH),
		);
		const typical = paletteRgb.traceTypical;
		for (let column = firstColumn; column <= lastColumn; column += 1) {
			const x = this.#screenX(columnX(trace, column, camera.blockGap));
			if (x < -margin || x > width + margin) {
				continue;
			}
			for (let row = firstRow; row <= lastRow; row += 1) {
				const y = this.#screenY(rowY(trace, row));
				const index = this.#push(
					list,
					KIND_TRACE,
					cyclingDigit(trace, column, row, shot, timeMs),
					x,
					y,
					em,
					em,
				);
				if (index < 0) {
					return;
				}
				const gain = cyclingGain(trace, column, row);
				const offset = index * COLOR_STRIDE;
				list.color[offset] = typical.r * gain;
				list.color[offset + 1] = typical.g * gain;
				list.color[offset + 2] = typical.b * gain;
				list.color[offset + 3] = 1;
				list.glow[offset] = typical.r;
				list.glow[offset + 1] = typical.g;
				list.glow[offset + 2] = typical.b;
				list.glow[offset + 3] = GLOW_GRID;
			}
		}
	}

	#composeNumber(timeMs: number, list: DisplayList, opacity: number): void {
		const trace = this.plan.trace;
		const layout = trace.layout;
		const em = layout.em * this.#camera.scale;
		const y = this.#screenY(layout.targetY);
		const bright = paletteRgb.traceBright;
		const brightest = paletteRgb.traceBrightest;
		for (let char = 0; char < trace.numberChars.length; char += 1) {
			const glyph = this.#numberGlyphs[char] ?? -1;
			if (glyph < 0) {
				continue;
			}
			const brightness = numberCharBrightness(trace, char, timeMs);
			if (brightness <= 0) {
				continue;
			}
			const x = this.#screenX(layout.headerCharX[char] ?? 0);
			if (x < -em || x > this.plan.layout.width + em) {
				continue;
			}
			const index = this.#push(list, KIND_TRACE, glyph, x, y, em, em);
			if (index < 0) {
				return;
			}
			const highlight = (brightness - 1) / 0.35;
			const offset = index * COLOR_STRIDE;
			list.color[offset] = lerp(bright.r, brightest.r, highlight);
			list.color[offset + 1] = lerp(bright.g, brightest.g, highlight);
			list.color[offset + 2] = lerp(bright.b, brightest.b, highlight);
			list.color[offset + 3] = opacity;
			list.glow[offset] = bright.r;
			list.glow[offset + 1] = bright.g;
			list.glow[offset + 2] = bright.b;
			list.glow[offset + 3] = GLOW_NUMBER;
		}
	}

	#composeGrille(list: DisplayList): void {
		const camera = this.#camera;
		const triadPx = camera.scale * GRILLE_TRIAD;
		const amount =
			smoothstep(GRILLE_VISIBLE_FROM_PX, GRILLE_VISIBLE_TO_PX, triadPx) *
			(1 - smoothstep(GRILLE_HIDDEN_FROM_PX, GRILLE_HIDDEN_TO_PX, triadPx));
		list.grille.amount = amount;
		list.grille.triadPx = triadPx;
		list.grille.originX = this.#screenX(0);
		list.grille.fringePx = amount * Math.min(MAX_FRINGE_PX, triadPx * 0.12);
	}

	#composeDive(timeMs: number, list: DisplayList): void {
		const trace = this.plan.trace;
		if (this.#options.dive) {
			writeDive(trace, timeMs, this.#camera, this.#dive);
			const opacity = 1 - smoothstep(DIVE_NUMBER_FADE_FROM, DIVE_NUMBER_FADE_TO, this.#dive.entry);
			if (opacity > 0) {
				this.#composeNumber(timeMs, list, opacity);
				this.#composeGrille(list);
			}
			list.tunnel = this.#dive;
			return;
		}
		writeCloseUpCamera(trace, trace.phase8StartMs, this.#camera);
		const fadeOut = 1 - smoothstep(trace.phase8StartMs, trace.peakMs, timeMs);
		if (fadeOut > 0) {
			this.#composeNumber(timeMs, list, fadeOut);
		}
		writeDive(trace, timeMs, this.#scratchCamera, this.#dive);
		list.fadeGlow = this.#dive.brightness;
	}
}
