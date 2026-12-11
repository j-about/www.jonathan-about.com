// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { ASCII_ART_BLOCK, fitArt, fitArtWidth, reachScrollingArt } from '../app/lib/art-fit.ts';

afterEach(() => {
	vi.restoreAllMocks();
	document.body.replaceChildren();
});

/** Width of the logo boxes, in CSS pixels. */
const BOX_WIDTH = 304;

/**
 * A logo box as the server renders it, in the Tab order, with `overflow-x`
 * `overflow` and art `artWidth` pixels wide.
 */
function logo(overflow: string, artWidth: number): HTMLElement {
	const box = document.createElement('div');
	box.setAttribute('data-block', ASCII_ART_BLOCK);
	box.setAttribute('role', 'img');
	box.setAttribute('aria-label', 'project');
	box.setAttribute('tabindex', '0');
	box.style.overflowX = overflow;
	box.innerHTML = '<pre aria-hidden="true">art</pre>';
	Object.defineProperty(box, 'clientWidth', { value: BOX_WIDTH, configurable: true });
	Object.defineProperty(box, 'scrollWidth', {
		value: Math.max(BOX_WIDTH, artWidth),
		configurable: true,
	});
	document.body.append(box);
	return box;
}

/** How a fake browser draws the art: what it rounds, and the real size of a column and a row. */
interface Engine {
	/** Rounds a font size, or the advance of a character, to the engine's layout unit. */
	readonly roundText: (length: number) => number;
	/** Rounds the height of a line box. */
	readonly roundLine: (length: number) => number;
	/** Advance of a column, in `em`, with the spacing of the user's styles. */
	readonly column: number;
	/** Height of a row, in `em`, with the line height of the user's styles. */
	readonly row: number;
}

/** Firefox: font sizes and advances in app units, 1/60 px. */
const toSixtieth = (length: number): number => Math.round(length * 60) / 60;
/** Chromium: line boxes in layout units, 1/64 px, up. */
const upToSixtyFourth = (length: number): number => Math.ceil(length * 64) / 64;
const exact = (length: number): number => length;

/** A number set in the custom property `name` of `element`, or `fallback`. */
function own(element: HTMLElement, name: string, fallback: number): number {
	const value = Number.parseFloat(element.style.getPropertyValue(name));
	return Number.isFinite(value) ? value : fallback;
}

interface FakeLogo {
	readonly output: HTMLElement;
	readonly logo: HTMLElement;
	/** The drawing as laid out now. */
	readonly drawing: () => {
		readonly fontSize: number;
		readonly width: number;
		readonly height: number;
	};
	/** Makes the box of the art `width` pixels wide. */
	readonly resize: (width: number) => void;
}

/**
 * A logo of `columns` by `rows`, alone on its screen in an output area
 * `height` pixels high whose text is 14 px, laid out by `engine` as the
 * stylesheet sizes it: the font size is the least of the text size, the size
 * at which the columns fill the box and, down to half the text size, the size
 * at which the rows fill the area.
 */
function fakeLogo(engine: Engine, columns: number, rows: number, height: number): FakeLogo {
	const textSize = 14;
	let boxWidth = BOX_WIDTH;
	const output = document.createElement('div');
	const logo = document.createElement('div');
	logo.setAttribute('data-block', ASCII_ART_BLOCK);
	logo.style.fontSize = `${textSize}px`;
	const art = document.createElement('pre');
	art.style.setProperty('--ascii-columns', String(columns));
	art.style.setProperty('--ascii-rows', String(rows));
	art.style.setProperty('--ascii-line-height', '1.15');
	art.textContent = 'art';
	logo.append(art);
	output.append(logo);
	document.body.append(output);
	const drawing = () => {
		const widthFit =
			(boxWidth - own(logo, '--ascii-inline-reserve', 0)) /
			(columns * own(logo, '--ascii-column', 0.6));
		const heightFit =
			(height - own(logo, '--ascii-reserve', 0)) / (rows * own(logo, '--ascii-row', 1.15));
		const fontSize = engine.roundText(
			Math.min(textSize, widthFit, Math.max(textSize / 2, heightFit)),
		);
		return {
			fontSize,
			width: columns * engine.roundText(fontSize * engine.column),
			height: rows * engine.roundLine(fontSize * engine.row),
		};
	};
	vi.spyOn(output, 'getBoundingClientRect').mockImplementation(
		() => new DOMRect(0, 0, BOX_WIDTH, height),
	);
	Object.defineProperty(output, 'clientHeight', { value: Math.round(height), configurable: true });
	for (const element of [logo, art]) {
		vi.spyOn(element, 'getBoundingClientRect').mockImplementation(
			() => new DOMRect(0, 0, boxWidth, drawing().height),
		);
	}
	vi.spyOn(Range.prototype, 'getBoundingClientRect').mockImplementation(() => {
		const { width, height: drawn } = drawing();
		return new DOMRect(0, 0, width, drawn);
	});
	const computed = window.getComputedStyle.bind(window);
	vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
		const style = computed(element, pseudo);
		if (element !== art) {
			return style;
		}
		return new Proxy(style, {
			get: (target, property) => {
				if (property === 'fontSize') {
					return `${drawing().fontSize}px`;
				}
				const value: unknown = Reflect.get(target, property, target);
				return typeof value === 'function' ? value.bind(target) : value;
			},
		});
	});
	return {
		output,
		logo,
		drawing,
		resize: (width) => {
			boxWidth = width;
		},
	};
}

describe('fitArt', () => {
	it('fits a drawing that rounding widens by a fraction of a pixel', () => {
		// Letter spacing widens the columns to 0.72em; Firefox rounds the font size and advances.
		const engine: Engine = { roundText: toSixtieth, roundLine: exact, column: 0.72, row: 1.15 };
		const fake = fakeLogo(engine, 46, 10, 1000);
		fitArt(fake.output, [fake.logo]);
		const { fontSize, width } = fake.drawing();
		expect(width).toBeLessThanOrEqual(BOX_WIDTH);
		// At most a few units of the font size smaller than the largest that fits.
		expect(fontSize).toBeGreaterThan(BOX_WIDTH / (46 * 0.72) - 0.1);
	});

	it('fits a drawing that rounding heightens by a fraction of a pixel', () => {
		// Chromium rounds the line boxes of 14 rows in an area 200 px high.
		const engine: Engine = { roundText: exact, roundLine: upToSixtyFourth, column: 0.6, row: 1.15 };
		const fake = fakeLogo(engine, 20, 14, 200);
		fitArt(fake.output, [fake.logo]);
		const { fontSize, height } = fake.drawing();
		expect(height).toBeLessThanOrEqual(200);
		expect(fontSize).toBeGreaterThan(200 / (14 * 1.15) - 0.1);
	});

	it('fits wide logos whatever the rounding', () => {
		const engines: Engine[] = [
			{ roundText: toSixtieth, roundLine: upToSixtyFourth, column: 0.72, row: 1.5 },
			{ roundText: toSixtieth, roundLine: upToSixtyFourth, column: 0.6, row: 1.15 },
		];
		for (const engine of engines) {
			for (let columns = 30; columns <= 300; columns += 1) {
				const fake = fakeLogo(engine, columns, 12, 335.5);
				fitArt(fake.output, [fake.logo]);
				const { fontSize, width, height } = fake.drawing();
				expect(width).toBeLessThanOrEqual(BOX_WIDTH);
				expect(fontSize <= 7 || height <= 335.5).toBe(true);
				vi.restoreAllMocks();
				document.body.replaceChildren();
			}
		}
	});

	it('gives the logo back the stylesheet values when they fit', () => {
		const engine: Engine = { roundText: exact, roundLine: exact, column: 0.6, row: 1.15 };
		const fake = fakeLogo(engine, 46, 10, 1000);
		fake.logo.style.setProperty('--ascii-column', '0.8');
		fake.logo.style.setProperty('--ascii-inline-reserve', '4px');
		fitArt(fake.output, [fake.logo]);
		expect(fake.logo.getAttribute('style')).toBe('font-size: 14px;');
	});
});

describe('fitArtWidth', () => {
	it('fits the logos again to a narrower box, from the values that fitted them', () => {
		const engine: Engine = { roundText: toSixtieth, roundLine: exact, column: 0.72, row: 1.15 };
		const fake = fakeLogo(engine, 42, 10, 1000);
		fitArt(fake.output, [fake.logo]);
		const column = fake.logo.style.getPropertyValue('--ascii-column');
		expect(column).not.toBe('');
		// A scroll bar beside the document takes 15 px from the output: the rounding differs.
		fake.resize(289);
		expect(fake.drawing().width).toBeGreaterThan(289);
		fitArtWidth([fake.logo]);
		expect(fake.drawing().width).toBeLessThanOrEqual(289);
		// The values measured in the wider box are kept, or grown.
		expect(
			Number.parseFloat(fake.logo.style.getPropertyValue('--ascii-column')),
		).toBeGreaterThanOrEqual(Number.parseFloat(column));
	});
});

function tabIndexes(blocks: readonly HTMLElement[]): (string | null)[] {
	return blocks.map((block) => block.getAttribute('tabindex'));
}

describe('reachScrollingArt', () => {
	it('keeps a logo whose box scrolls its art in the Tab order', () => {
		const logos = [logo('auto', BOX_WIDTH + 40), logo('scroll', BOX_WIDTH + 1)];
		reachScrollingArt(logos);
		expect(tabIndexes(logos)).toEqual(['0', '0']);
	});

	it('keeps a logo whose drawing passes its box by a fraction of a pixel in the Tab order', () => {
		// Scroll sizes are whole pixels: the box reads as wide as the art.
		const box = logo('auto', BOX_WIDTH);
		const art = box.querySelector('pre');
		expect(art).not.toBeNull();
		if (art !== null) {
			vi.spyOn(art, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, BOX_WIDTH, 100));
		}
		vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue(
			new DOMRect(0, 0, BOX_WIDTH + 0.3, 100),
		);
		reachScrollingArt([box]);
		expect(box.getAttribute('tabindex')).toBe('0');
	});

	it('takes the logos that do not scroll out of the Tab order', () => {
		const logos = [logo('auto', BOX_WIDTH), logo('visible', BOX_WIDTH + 40)];
		reachScrollingArt(logos);
		expect(tabIndexes(logos)).toEqual([null, null]);
	});

	it('puts a logo back in the Tab order once it scrolls', () => {
		const box = logo('auto', BOX_WIDTH + 40);
		box.removeAttribute('tabindex');
		reachScrollingArt([box]);
		expect(box.getAttribute('tabindex')).toBe('0');
	});

	it('never gives the art, hidden from assistive technologies, a Tab stop', () => {
		const box = logo('auto', BOX_WIDTH + 40);
		reachScrollingArt([box]);
		expect(box.querySelector('pre')?.hasAttribute('tabindex')).toBe(false);
	});

	it('leaves the other blocks alone', () => {
		const paragraph = document.createElement('p');
		paragraph.setAttribute('data-block', '');
		paragraph.setAttribute('tabindex', '0');
		document.body.append(paragraph);
		reachScrollingArt([paragraph]);
		expect(paragraph.getAttribute('tabindex')).toBe('0');
	});
});
