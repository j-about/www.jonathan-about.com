/**
 * Canvas 2D renderer, used when WebGL is unavailable.
 *
 * Glyphs are copied from sprite sheets rasterised once per size, with their
 * glow baked in: one sheet per rain brightness band, one per terminal text
 * size and three for the trace digits (cycling, locked and highlight).
 * Phase 8 is a cross-fade from the close-up to a soft glow in place of the
 * dive, and the phase 10 light is drawn from prerendered gradients.
 *
 * The sheets are built one per step: one per task by `prepare`, and all
 * at once by a `resize` that changes their sizes. A `resize` that keeps the
 * text sizes and the pixel ratio keeps the sheets.
 */
import { rainFont, terminalFont, traceFont } from '@jonathan-about/fonts';
import { cssRgb, paletteRgb, type Rgb, scaleRgb } from '../../colors.ts';
import type { ResolvedContent } from '../../content.ts';
import { isMirroredRainGlyph, RAIN_GLYPHS } from '../../sequencer/glyphs.ts';
import type { RingGeometry } from '../../sequencer/trace.ts';
import { CYCLING_GAIN_MAX } from '../../sequencer/trace.ts';
import {
	CAP_HEIGHT_EM,
	COLOR_STRIDE,
	type DisplayList,
	KIND_RAIN,
	KIND_SOLID,
	KIND_TERMINAL,
	KIND_TRACE,
	trailColor,
} from '../display-list.ts';
import type { FrameRenderer } from '../frame-renderer.ts';
import { drawGlyph, type GlyphStyle } from '../raster.ts';
import { eventLoopYield, runInSlices, runToEnd } from '../time-slicing.ts';

/** Brightness bands of the rain trail sheets, as trail levels. */
const RAIN_BANDS = [0.08, 0.3, 0.55, 0.75, 0.9, 1] as const;
/** Em size of the trace sheets; larger digits are drawn as text. */
const TRACE_SHEET_EM = 120;
/** Glow blur radius as a fraction of the em size. */
const GLOW_BLUR = 0.18;
const GRADIENT_SIZE = 256;

/** Thrown when the browser cannot create a 2D context. */
export class Canvas2dUnavailableError extends Error {
	override readonly name = 'Canvas2dUnavailableError';
}

/** Em sizes, in CSS pixels, of the rain glyphs, the title letters and the boot messages. */
export interface TextSizes {
	readonly rainEm: number;
	readonly titleEm: number;
	readonly messageEm: number;
}

interface Sheet {
	readonly canvas: HTMLCanvasElement;
	/** Side of a cell in sheet pixels. */
	readonly cell: number;
	/** Em size the glyphs were drawn at, in sheet pixels. */
	readonly em: number;
}

interface Sheets {
	/** One per entry of `RAIN_BANDS`. */
	readonly rain: readonly Sheet[];
	readonly head: Sheet;
	readonly title: Sheet;
	readonly message: Sheet;
	readonly grid: Sheet;
	readonly number: Sheet;
	readonly highlight: Sheet;
}

/** Everything the sheets depend on besides the content and the faces. */
interface SheetSizes extends TextSizes {
	readonly pixelRatio: number;
}

function sameSizes(a: SheetSizes, b: SheetSizes): boolean {
	return (
		a.rainEm === b.rainEm &&
		a.titleEm === b.titleEm &&
		a.messageEm === b.messageEm &&
		a.pixelRatio === b.pixelRatio
	);
}

function createCanvas(doc: Document, width: number, height: number): HTMLCanvasElement {
	const canvas = doc.createElement('canvas');
	canvas.width = Math.max(1, Math.ceil(width));
	canvas.height = Math.max(1, Math.ceil(height));
	return canvas;
}

function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
	const context = canvas.getContext('2d');
	if (context === null) {
		throw new Canvas2dUnavailableError('Canvas 2D is not available.');
	}
	return context;
}

/** Draws `chars` in one row of cells, in `color` with a baked glow of `glow`. */
function buildSheet(
	doc: Document,
	chars: readonly string[],
	style: GlyphStyle,
	color: Rgb,
	glow: Rgb,
	pixelRatio: number,
	mirroredAt: (index: number) => boolean,
): Sheet {
	const em = style.emPx * pixelRatio;
	const cell = Math.ceil(em * 1.5);
	const canvas = createCanvas(doc, cell * Math.max(1, chars.length), cell);
	const context = context2d(canvas);
	context.fillStyle = cssRgb(color);
	context.shadowColor = cssRgb(glow);
	context.shadowBlur = em * GLOW_BLUR;
	const scaled: GlyphStyle = { ...style, emPx: em };
	chars.forEach((char, index) => {
		drawGlyph(context, char, scaled, index * cell, 0, cell, mirroredAt(index));
	});
	return { canvas, cell, em };
}

/** Radial gradient sprite from `color` at the centre to transparent. */
function radialSprite(doc: Document, color: Rgb, falloff: number): HTMLCanvasElement {
	const canvas = createCanvas(doc, GRADIENT_SIZE, GRADIENT_SIZE);
	const context = context2d(canvas);
	const half = GRADIENT_SIZE / 2;
	const gradient = context.createRadialGradient(half, half, 0, half, half, half);
	for (let step = 0; step <= 8; step += 1) {
		const t = step / 8;
		const alpha = Math.exp(-((t * falloff) ** 2));
		const channels = `${Math.round(color.r * 255)} ${Math.round(color.g * 255)} ${Math.round(color.b * 255)}`;
		gradient.addColorStop(t, `rgb(${channels} / ${alpha * (1 - t)})`);
	}
	context.fillStyle = gradient;
	context.fillRect(0, 0, GRADIENT_SIZE, GRADIENT_SIZE);
	return canvas;
}

/** Steps that build every sheet for `sizes`, one sheet per step; the last returns them. */
function* sheetSteps(
	doc: Document,
	resolved: ResolvedContent,
	sizes: SheetSizes,
): Generator<void, Sheets, undefined> {
	const ratio = sizes.pixelRatio;
	const rainStyle: GlyphStyle = {
		stack: rainFont.stack,
		emPx: sizes.rainEm,
		capHeightEm: CAP_HEIGHT_EM.rain,
	};
	const greens = new Float32Array(4);
	const rain: Sheet[] = [];
	for (const level of RAIN_BANDS) {
		trailColor(level, greens, 0);
		const color = { r: greens[0] ?? 0, g: greens[1] ?? 0, b: greens[2] ?? 0 };
		rain.push(buildSheet(doc, RAIN_GLYPHS, rainStyle, color, color, ratio, isMirroredRainGlyph));
		yield;
	}
	const head = buildSheet(
		doc,
		RAIN_GLYPHS,
		rainStyle,
		paletteRgb.rainHeadCore,
		paletteRgb.rainHead,
		ratio,
		isMirroredRainGlyph,
	);
	yield;
	const terminal = resolved.terminalCharacters;
	const notMirrored = (): boolean => false;
	const title = buildSheet(
		doc,
		terminal,
		{ stack: terminalFont.stack, emPx: sizes.titleEm, capHeightEm: CAP_HEIGHT_EM.terminal },
		paletteRgb.terminalCore,
		paletteRgb.terminalGlow,
		ratio,
		notMirrored,
	);
	yield;
	const message = buildSheet(
		doc,
		terminal,
		{ stack: terminalFont.stack, emPx: sizes.messageEm, capHeightEm: CAP_HEIGHT_EM.terminal },
		paletteRgb.terminalCore,
		paletteRgb.terminalGlow,
		ratio,
		notMirrored,
	);
	yield;
	const traceStyle: GlyphStyle = {
		stack: traceFont.stack,
		emPx: TRACE_SHEET_EM,
		capHeightEm: CAP_HEIGHT_EM.trace,
	};
	const trace = resolved.traceCharacters;
	const grid = buildSheet(
		doc,
		trace,
		traceStyle,
		scaleRgb(paletteRgb.traceTypical, CYCLING_GAIN_MAX),
		paletteRgb.traceTypical,
		1,
		notMirrored,
	);
	yield;
	const number = buildSheet(
		doc,
		trace,
		traceStyle,
		paletteRgb.traceBright,
		paletteRgb.traceBright,
		1,
		notMirrored,
	);
	yield;
	const highlight = buildSheet(
		doc,
		trace,
		traceStyle,
		paletteRgb.traceBrightest,
		paletteRgb.traceBright,
		1,
		notMirrored,
	);
	return { rain, head, title, message, grid, number, highlight };
}

export class Canvas2dFrameRenderer implements FrameRenderer {
	readonly kind = 'canvas2d';
	readonly canvas: HTMLCanvasElement;
	readonly #context: CanvasRenderingContext2D;
	readonly #doc: Document;
	readonly #resolved: ResolvedContent;
	#titleEm: number;
	#messageEm: number;
	readonly #bandGreens: Float32Array;
	readonly #bloomSprite: HTMLCanvasElement;
	readonly #haloSprite: HTMLCanvasElement;
	readonly #glowSprite: HTMLCanvasElement;
	readonly #cursorStyle = cssRgb(paletteRgb.cursor);
	readonly #traceFill = cssRgb(paletteRgb.traceBright);
	#sheets: Sheets | null = null;
	/** Sizes the current sheets were built for. */
	#sheetSizes: SheetSizes | null = null;
	/** Aborted by `dispose()`, which cancels a preparation in progress. */
	readonly #lifetime = new AbortController();
	#rainEm = 1;
	#width = 1;
	#height = 1;
	#pixelRatio = 1;
	#largeFont = '';
	#largeFontSize = 0;

	/**
	 * @throws {Canvas2dUnavailableError} when the browser cannot create a 2D context.
	 */
	constructor(canvas: HTMLCanvasElement, resolved: ResolvedContent, sizes: TextSizes) {
		this.canvas = canvas;
		const context = canvas.getContext('2d', { alpha: false });
		if (context === null) {
			throw new Canvas2dUnavailableError('Canvas 2D is not available.');
		}
		this.#context = context;
		this.#doc = canvas.ownerDocument;
		this.#resolved = resolved;
		this.#rainEm = sizes.rainEm;
		this.#titleEm = sizes.titleEm;
		this.#messageEm = sizes.messageEm;
		const greens = new Float32Array(4);
		this.#bandGreens = Float32Array.from(RAIN_BANDS, (level) => {
			trailColor(level, greens, 0);
			return greens[1] ?? 0;
		});
		this.#bloomSprite = radialSprite(this.#doc, paletteRgb.bloom, 2.2);
		this.#haloSprite = radialSprite(this.#doc, paletteRgb.terminalGlow, 1.2);
		this.#glowSprite = radialSprite(this.#doc, paletteRgb.tunnel, 1.4);
	}

	get ready(): boolean {
		return this.#sheets !== null;
	}

	/**
	 * Builds the sprite sheets once the faces are loaded, one sheet per task,
	 * yielding to the event loop in between, for the sizes of the last
	 * `resize`; builds them again when a `resize` changed the sizes
	 * meanwhile. Until then frames are black. The cross-fade needs no ring.
	 */
	async prepare(_doc: Document, _resolved: ResolvedContent): Promise<RingGeometry | null> {
		const win = this.#doc.defaultView;
		if (win === null) {
			throw new Error('The document is not in a window.');
		}
		const signal = this.#lifetime.signal;
		const performance = win.performance;
		const options = {
			signal,
			yieldToEventLoop: eventLoopYield(win),
			now: (): number => performance.now(),
			// Blink (Chromium) finishes the drawing of a canvas at the end of the task, a cost
			// that the time of a slice does not include, so each sheet has a task of its own.
			budgetMs: 0,
		};
		await options.yieldToEventLoop();
		let sizes = this.#currentSizes();
		let sheets = await runInSlices(sheetSteps(this.#doc, this.#resolved, sizes), options);
		while (!sameSizes(sizes, this.#currentSizes())) {
			sizes = this.#currentSizes();
			sheets = await runInSlices(sheetSteps(this.#doc, this.#resolved, sizes), options);
		}
		signal.throwIfAborted();
		this.#sheets = sheets;
		this.#sheetSizes = sizes;
		return null;
	}

	/** Sets the text sizes of a layout; the sheets are rebuilt by the next `resize`. */
	setTextSizes(sizes: TextSizes): void {
		this.#rainEm = sizes.rainEm;
		this.#titleEm = sizes.titleEm;
		this.#messageEm = sizes.messageEm;
	}

	resize(width: number, height: number, pixelRatio: number, _capacity: number): void {
		this.#width = Math.max(1, width);
		this.#height = Math.max(1, height);
		this.#pixelRatio = pixelRatio;
		this.canvas.width = Math.max(1, Math.round(this.#width * pixelRatio));
		this.canvas.height = Math.max(1, Math.round(this.#height * pixelRatio));
		const sizes = this.#currentSizes();
		if (
			this.#sheets !== null &&
			(this.#sheetSizes === null || !sameSizes(this.#sheetSizes, sizes))
		) {
			this.#sheets = runToEnd(sheetSteps(this.#doc, this.#resolved, sizes));
			this.#sheetSizes = sizes;
		}
	}

	#currentSizes(): SheetSizes {
		return {
			rainEm: this.#rainEm,
			titleEm: this.#titleEm,
			messageEm: this.#messageEm,
			pixelRatio: this.#pixelRatio,
		};
	}

	#rainSheet(sheets: Sheets, green: number): Sheet | null {
		if (green > 0.9) {
			return sheets.head;
		}
		let best = 0;
		let bestDistance = Number.POSITIVE_INFINITY;
		for (let band = 0; band < this.#bandGreens.length; band += 1) {
			const distance = Math.abs((this.#bandGreens[band] ?? 0) - green);
			if (distance < bestDistance) {
				bestDistance = distance;
				best = band;
			}
		}
		return sheets.rain[best] ?? null;
	}

	/** Copies cell `glyph` of `sheet`, scaled so that its em becomes `em` CSS pixels. */
	#blit(sheet: Sheet, glyph: number, x: number, y: number, em: number): void {
		const size = (sheet.cell * em) / sheet.em;
		this.#context.drawImage(
			sheet.canvas,
			glyph * sheet.cell,
			0,
			sheet.cell,
			sheet.cell,
			x - size / 2,
			y - size / 2,
			size,
			size,
		);
	}

	/** Draws a digit larger than the sheets as text, with a glow when it belongs to the number. */
	#largeDigit(char: string, x: number, y: number, em: number, glow: boolean): void {
		const context = this.#context;
		const size = Math.round(em);
		if (size !== this.#largeFontSize) {
			this.#largeFontSize = size;
			this.#largeFont = `400 ${size}px ${traceFont.stack}`;
		}
		context.font = this.#largeFont;
		context.textAlign = 'center';
		context.textBaseline = 'alphabetic';
		if (glow) {
			context.shadowColor = this.#traceFill;
			context.shadowBlur = em * GLOW_BLUR * this.#pixelRatio * 0.5;
		}
		context.fillText(char, x, y + (CAP_HEIGHT_EM.trace * em) / 2);
		if (glow) {
			context.shadowBlur = 0;
		}
	}

	render(list: DisplayList): void {
		const context = this.#context;
		context.setTransform(this.#pixelRatio, 0, 0, this.#pixelRatio, 0, 0);
		context.globalAlpha = 1;
		context.globalCompositeOperation = 'source-over';
		context.fillStyle = '#000000';
		context.fillRect(0, 0, this.#width, this.#height);
		const sheets = this.#sheets;
		if (sheets === null) {
			return;
		}
		const typicalGreen = paletteRgb.traceTypical.g * CYCLING_GAIN_MAX;
		const traceChars = this.#resolved.traceCharacters;

		for (let index = 0; index < list.count; index += 1) {
			const kind = list.kind[index] ?? KIND_RAIN;
			const offset = index * COLOR_STRIDE;
			const green = list.color[offset + 1] ?? 0;
			const alpha = list.color[offset + 3] ?? 0;
			if (alpha <= 0.002) {
				continue;
			}
			const x = list.x[index] ?? 0;
			const y = list.y[index] ?? 0;
			const em = list.w[index] ?? 0;
			const glyph = list.glyph[index] ?? 0;
			if (kind === KIND_RAIN) {
				const sheet = this.#rainSheet(sheets, green);
				if (sheet !== null) {
					context.globalAlpha = Math.min(1, alpha);
					this.#blit(sheet, glyph, x, y, em);
				}
			} else if (kind === KIND_TERMINAL) {
				const sheet = Math.abs(em - this.#titleEm) < 0.5 ? sheets.title : sheets.message;
				context.globalAlpha = Math.min(1, alpha);
				this.#blit(sheet, glyph, x, y, em);
			} else if (kind === KIND_SOLID) {
				context.globalAlpha = Math.min(1, alpha);
				context.fillStyle = this.#cursorStyle;
				const width = list.w[index] ?? 0;
				const height = list.h[index] ?? 0;
				context.fillRect(x - width / 2, y - height / 2, width, height);
			} else if (kind === KIND_TRACE) {
				const locked = green > 0.6;
				if (em > TRACE_SHEET_EM) {
					context.globalAlpha = Math.min(1, locked ? alpha : green / typicalGreen);
					context.fillStyle = this.#traceFill;
					this.#largeDigit(traceChars[glyph] ?? '', x, y, em, locked);
					continue;
				}
				const sheet = locked ? sheets.number : sheets.grid;
				context.globalAlpha = Math.min(1, locked ? alpha : green / typicalGreen);
				this.#blit(sheet, glyph, x, y, em);
				if (locked) {
					const highlight =
						((list.color[offset] ?? 0) - paletteRgb.traceBright.r) /
						(paletteRgb.traceBrightest.r - paletteRgb.traceBright.r);
					if (highlight > 0.01) {
						context.globalAlpha = Math.min(1, highlight * alpha);
						this.#blit(sheets.highlight, glyph, x, y, em);
					}
				}
			}
		}

		if (list.fadeGlow > 0) {
			const size = Math.max(this.#width, this.#height) * 1.3;
			context.globalAlpha = Math.min(1, list.fadeGlow * 0.6);
			context.globalCompositeOperation = 'lighter';
			context.drawImage(
				this.#glowSprite,
				this.#width / 2 - size / 2,
				this.#height / 2 - size / 2,
				size,
				size,
			);
		}
		const bloom = list.bloom;
		if (bloom !== null && bloom.intensity > 0) {
			const centerX = bloom.x * this.#width;
			const centerY = bloom.y * this.#height;
			context.globalCompositeOperation = 'lighter';
			context.globalAlpha = Math.min(1, bloom.intensity * 0.5);
			const halo = bloom.radius * 6;
			context.drawImage(this.#haloSprite, centerX - halo / 2, centerY - halo / 2, halo, halo);
			context.globalAlpha = Math.min(1, bloom.intensity);
			const core = bloom.radius * 2.5;
			context.drawImage(this.#bloomSprite, centerX - core / 2, centerY - core / 2, core, core);
			const streakHeight = Math.max(2, bloom.radius * 0.35);
			context.drawImage(
				this.#bloomSprite,
				centerX - bloom.streak,
				centerY - streakHeight / 2,
				bloom.streak * 2,
				streakHeight,
			);
		}
		context.globalAlpha = 1;
		context.globalCompositeOperation = 'source-over';
	}

	dispose(): void {
		this.#lifetime.abort();
		this.#sheets = null;
		this.#sheetSizes = null;
		this.canvas.width = 1;
		this.canvas.height = 1;
	}
}
