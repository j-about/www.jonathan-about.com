import { describe, expect, it } from 'vitest';
import { resolveContent } from '../../content.ts';
import { SEED_CONTENT } from '../../fixtures/seed-content.ts';
import type { RasterContext, RasterContextFactory } from '../raster.ts';
import { runInSlices, runToEnd } from '../time-slicing.ts';
import { type AtlasEntry, type GlyphAtlas, glyphAtlasSteps } from './atlas.ts';

type Matrix = readonly [number, number, number, number, number, number];

interface DrawingState {
	font: string;
	textAlign: CanvasTextAlign;
	textBaseline: CanvasTextBaseline;
	fillStyle: string | CanvasGradient | CanvasPattern;
	globalCompositeOperation: GlobalCompositeOperation;
	transform: Matrix;
}

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
/** Sub-samples per pixel side when covering a glyph shape. */
const SUPERSAMPLING = 4;

function multiply(m: Matrix, n: Matrix): Matrix {
	return [
		m[0] * n[0] + m[2] * n[1],
		m[1] * n[0] + m[3] * n[1],
		m[0] * n[2] + m[2] * n[3],
		m[1] * n[2] + m[3] * n[3],
		m[0] * n[4] + m[2] * n[5] + m[4],
		m[1] * n[4] + m[3] * n[5] + m[5],
	];
}

function invert(m: Matrix): Matrix {
	const determinant = m[0] * m[3] - m[1] * m[2];
	return [
		m[3] / determinant,
		-m[1] / determinant,
		-m[2] / determinant,
		m[0] / determinant,
		(m[2] * m[5] - m[3] * m[4]) / determinant,
		(m[1] * m[4] - m[0] * m[5]) / determinant,
	];
}

function apply(m: Matrix, x: number, y: number): [number, number] {
	return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/**
 * Whether the point (`u`, `v`) of a glyph's own space is ink. The space has
 * its origin on the anchor of the text (centre of the advance, baseline) and
 * is measured in em. A zero is a ring; any other character is an asymmetric
 * stem and bar whose positions depend on its code, so that mirrored and
 * unmirrored glyphs and different characters all give different coverage.
 */
function isInk(char: string, u: number, v: number): boolean {
	if (char === '0') {
		const outer = (u / 0.28) ** 2 + ((v + 0.35) / 0.35) ** 2;
		const inner = (u / 0.15) ** 2 + ((v + 0.35) / 0.22) ** 2;
		return outer <= 1 && inner > 1;
	}
	const code = char.codePointAt(0) ?? 0;
	const stemLeft = -0.3 + (code % 5) * 0.03;
	const stem = u >= stemLeft && u < stemLeft + 0.11 && v >= -0.7 && v < 0;
	const barTop = -0.7 + ((code >> 3) % 6) * 0.1;
	const barRight = -0.1 + (code % 7) * 0.06;
	const bar = u >= -0.3 && u < barRight && v >= barTop && v < barTop + 0.09;
	return stem || bar;
}

/**
 * Canvas 2D context with the drawing state of a real one (save and restore,
 * transforms, fill style) that draws every character as a deterministic,
 * anti-aliased shape (see `isInk`), so that atlases can be built in Node.js.
 */
class FakeRasterContext implements RasterContext {
	readonly #width: number;
	readonly #height: number;
	readonly #pixels: Uint8ClampedArray;
	#state: DrawingState = {
		font: '10px sans-serif',
		textAlign: 'start',
		textBaseline: 'alphabetic',
		fillStyle: '#000000',
		globalCompositeOperation: 'source-over',
		transform: IDENTITY,
	};
	readonly #saved: DrawingState[] = [];

	constructor(width: number, height: number) {
		this.#width = width;
		this.#height = height;
		this.#pixels = new Uint8ClampedArray(width * height * 4);
	}

	get font(): string {
		return this.#state.font;
	}
	set font(value: string) {
		this.#state.font = value;
	}
	get textAlign(): CanvasTextAlign {
		return this.#state.textAlign;
	}
	set textAlign(value: CanvasTextAlign) {
		this.#state.textAlign = value;
	}
	get textBaseline(): CanvasTextBaseline {
		return this.#state.textBaseline;
	}
	set textBaseline(value: CanvasTextBaseline) {
		this.#state.textBaseline = value;
	}
	get fillStyle(): string | CanvasGradient | CanvasPattern {
		return this.#state.fillStyle;
	}
	set fillStyle(value: string | CanvasGradient | CanvasPattern) {
		this.#state.fillStyle = value;
	}
	get globalCompositeOperation(): GlobalCompositeOperation {
		return this.#state.globalCompositeOperation;
	}
	set globalCompositeOperation(value: GlobalCompositeOperation) {
		this.#state.globalCompositeOperation = value;
	}

	save(): void {
		this.#saved.push({ ...this.#state });
	}

	restore(): void {
		const state = this.#saved.pop();
		if (state !== undefined) {
			this.#state = state;
		}
	}

	setTransform(a?: number | DOMMatrix2DInit, b = 0, c = 0, d = 1, e = 0, f = 0): void {
		if (typeof a !== 'number') {
			throw new TypeError('The fake context only takes a transform as six numbers.');
		}
		this.#state.transform = [a, b, c, d, e, f];
	}

	translate(x: number, y: number): void {
		this.#state.transform = multiply(this.#state.transform, [1, 0, 0, 1, x, y]);
	}

	scale(x: number, y: number): void {
		this.#state.transform = multiply(this.#state.transform, [x, 0, 0, y, 0, 0]);
	}

	fillRect(x: number, y: number, width: number, height: number): void {
		const [m0, m1, m2, m3] = this.#state.transform;
		if (m1 !== 0 || m2 !== 0 || m0 <= 0 || m3 <= 0) {
			throw new RangeError('The fake context only fills rectangles without rotation or flip.');
		}
		const [left, top] = apply(this.#state.transform, x, y);
		const [right, bottom] = apply(this.#state.transform, x + width, y + height);
		const value = this.#fillValue();
		for (let py = Math.max(0, Math.round(top)); py < Math.min(this.#height, bottom); py += 1) {
			for (let px = Math.max(0, Math.round(left)); px < Math.min(this.#width, right); px += 1) {
				this.#paint(px, py, value, 1);
			}
		}
	}

	fillText(text: string, x: number, y: number): void {
		if (this.#state.textAlign !== 'center' || this.#state.textBaseline !== 'alphabetic') {
			throw new RangeError('The fake context only draws centred text on the alphabetic baseline.');
		}
		const em = Number(/(\d+(?:\.\d+)?)px/.exec(this.#state.font)?.[1]);
		if (!(em > 0)) {
			throw new RangeError(`No pixel size in the font "${this.#state.font}".`);
		}
		const value = this.#fillValue();
		const toUser = invert(this.#state.transform);
		for (let py = 0; py < this.#height; py += 1) {
			for (let px = 0; px < this.#width; px += 1) {
				let covered = 0;
				for (let sy = 0; sy < SUPERSAMPLING; sy += 1) {
					for (let sx = 0; sx < SUPERSAMPLING; sx += 1) {
						const [ux, uy] = apply(
							toUser,
							px + (sx + 0.5) / SUPERSAMPLING,
							py + (sy + 0.5) / SUPERSAMPLING,
						);
						if (isInk(text, (ux - x) / em, (uy - y) / em)) {
							covered += 1;
						}
					}
				}
				if (covered > 0) {
					this.#paint(px, py, value, covered / SUPERSAMPLING ** 2);
				}
			}
		}
	}

	getImageData(
		sx: number,
		sy: number,
		sw: number,
		sh: number,
	): { readonly data: Uint8ClampedArray } {
		const data = new Uint8ClampedArray(sw * sh * 4);
		for (let row = 0; row < sh; row += 1) {
			const start = ((sy + row) * this.#width + sx) * 4;
			data.set(this.#pixels.subarray(start, start + sw * 4), row * sw * 4);
		}
		return { data };
	}

	#fillValue(): number {
		const style = this.#state.fillStyle;
		if (this.#state.globalCompositeOperation !== 'source-over') {
			throw new RangeError('The fake context only composites source-over.');
		}
		if (style === '#000000') {
			return 0;
		}
		if (style === '#ffffff') {
			return 255;
		}
		throw new RangeError('The fake context only fills black or white.');
	}

	#paint(px: number, py: number, value: number, alpha: number): void {
		const index = (py * this.#width + px) * 4;
		const blended = (this.#pixels[index] ?? 0) * (1 - alpha) + value * alpha;
		this.#pixels.fill(blended, index, index + 3);
		this.#pixels[index + 3] = 255;
	}
}

/** A factory of fake contexts that records the size of every context it makes. */
function fakeFactory(): { create: RasterContextFactory; sizes: string[] } {
	const sizes: string[] = [];
	return {
		sizes,
		create: (width, height) => {
			sizes.push(`${width}x${height}`);
			return new FakeRasterContext(width, height);
		},
	};
}

/** A clock that moves on by `step` every time it is read. */
function tickingClock(step: number): () => number {
	let time = 0;
	return () => {
		time += step;
		return time;
	};
}

const resolved = resolveContent(SEED_CONTENT);

function cellCount(atlas: GlyphAtlas): number {
	return atlas.rain.length + atlas.terminal.length + 1 + atlas.trace.length;
}

function entries(atlas: GlyphAtlas): AtlasEntry[] {
	return [...atlas.rain, ...atlas.terminal, atlas.solid, ...atlas.trace];
}

interface PixelRect {
	readonly x0: number;
	readonly y0: number;
	readonly x1: number;
	readonly y1: number;
}

function rectOf(atlas: GlyphAtlas, entry: AtlasEntry): PixelRect {
	return {
		x0: Math.round(entry.u0 * atlas.width),
		y0: Math.round(entry.v0 * atlas.height),
		x1: Math.round(entry.u1 * atlas.width),
		y1: Math.round(entry.v1 * atlas.height),
	};
}

/** The texels of `rect`, row after row. */
function texelsOf(atlas: GlyphAtlas, rect: PixelRect): Uint8Array {
	const width = rect.x1 - rect.x0;
	const texels = new Uint8Array(width * (rect.y1 - rect.y0));
	for (let y = rect.y0; y < rect.y1; y += 1) {
		texels.set(
			atlas.data.subarray(y * atlas.width + rect.x0, y * atlas.width + rect.x1),
			(y - rect.y0) * width,
		);
	}
	return texels;
}

describe('glyphAtlasSteps', () => {
	const reference = runToEnd(glyphAtlasSteps(fakeFactory().create, resolved));

	it('lays out one non-empty cell per glyph, inside the atlas and apart from the others', () => {
		expect(reference.width).toBe(2048);
		expect(reference.data).toHaveLength(reference.width * reference.height);
		expect(reference.trace).toHaveLength(resolved.traceCharacters.length);
		expect(reference.terminal).toHaveLength(resolved.terminalCharacters.length);
		const rects = entries(reference).map((entry) => rectOf(reference, entry));
		for (const [index, rect] of rects.entries()) {
			expect(rect.x0).toBeGreaterThanOrEqual(0);
			expect(rect.y0).toBeGreaterThanOrEqual(0);
			expect(rect.x1).toBeLessThanOrEqual(reference.width);
			expect(rect.y1).toBeLessThanOrEqual(reference.height);
			expect(texelsOf(reference, rect).some((texel) => texel > 0)).toBe(true);
			for (const other of rects.slice(index + 1)) {
				const apart =
					rect.x1 <= other.x0 || other.x1 <= rect.x0 || rect.y1 <= other.y0 || other.y1 <= rect.y0;
				expect(apart).toBe(true);
			}
		}
		expect(reference.ring).not.toBeNull();
	});

	it('gives the same atlas when run in slices of one step', async () => {
		const factory = fakeFactory();
		let yields = 0;
		const sliced = await runInSlices(glyphAtlasSteps(factory.create, resolved), {
			signal: new AbortController().signal,
			now: tickingClock(1),
			budgetMs: 1,
			yieldToEventLoop: async () => {
				yields += 1;
			},
		});
		expect(yields).toBe(cellCount(reference));
		expect(factory.sizes).toEqual(['64x64', '192x192']);
		expect(sliced).toEqual(reference);
		expect(sliced.data).toEqual(reference.data);
	});

	it('gives the same atlas whatever the length of the slices', async () => {
		for (const budgetMs of [3, 8, 50]) {
			const sliced = await runInSlices(glyphAtlasSteps(fakeFactory().create, resolved), {
				signal: new AbortController().signal,
				now: tickingClock(1),
				budgetMs,
				yieldToEventLoop: async () => {},
			});
			expect(sliced).toEqual(reference);
		}
	});

	it('stops at the end of a slice once aborted, without creating the large canvas', async () => {
		const factory = fakeFactory();
		const controller = new AbortController();
		let yields = 0;
		const build = runInSlices(glyphAtlasSteps(factory.create, resolved), {
			signal: controller.signal,
			now: tickingClock(1),
			budgetMs: 1,
			yieldToEventLoop: async () => {
				yields += 1;
				if (yields === 5) {
					controller.abort();
				}
			},
		});
		await expect(build).rejects.toMatchObject({ name: 'AbortError' });
		expect(yields).toBe(5);
		expect(factory.sizes).toEqual(['64x64']);
	});
});
