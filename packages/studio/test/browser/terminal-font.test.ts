import { terminalFont } from '@jonathan-about/fonts';
import terminalFontDataUrl from '@jonathan-about/fonts/files/terminal-courier-prime-400.woff2?inline';
import { describe, expect, it } from 'vitest';
import {
	decodeDataUrl,
	type FontFaceFactory,
	type FontRegistry,
	type LoadableFace,
	registerTerminalFontIn,
	TerminalFontError,
	terminalFontDescriptors,
} from '../../src/terminal-font.ts';

interface FakeFace extends LoadableFace {
	readonly source: ArrayBuffer;
	readonly descriptors: FontFaceDescriptors;
	loads: number;
}

interface FakeFontApi {
	readonly registry: FontRegistry<FakeFace>;
	/** Faces added to the registry, in order. */
	readonly faces: FakeFace[];
	readonly createFace: FontFaceFactory<FakeFace>;
}

/** A font registry and face factory that record what the registration does. */
function fakeFontApi(outcome: () => Promise<void> = () => Promise.resolve()): FakeFontApi {
	const faces: FakeFace[] = [];
	const createFace: FontFaceFactory<FakeFace> = (family, source, descriptors) => {
		const face: FakeFace = {
			family,
			source,
			descriptors,
			loads: 0,
			get loaded() {
				return outcome();
			},
			load() {
				face.loads += 1;
				return outcome();
			},
		};
		return face;
	};
	const registry: FontRegistry<FakeFace> = {
		add(face) {
			faces.push(face);
		},
		[Symbol.iterator]: () => faces[Symbol.iterator](),
	};
	return { registry, faces, createFace };
}

describe('decodeDataUrl', () => {
	it('decodes a base64 data URL to its bytes', () => {
		expect(Array.from(decodeDataUrl('data:font/woff2;base64,d09GMgAB'))).toEqual([
			0x77, 0x4f, 0x46, 0x32, 0x00, 0x01,
		]);
	});

	it.each([
		'data:font/woff2,wOF2',
		'https://example.com/font.woff2',
		'data:font/woff2;base64,not base64!',
	])('refuses %j', (dataUrl) => {
		expect(() => decodeDataUrl(dataUrl)).toThrow(TerminalFontError);
	});
});

describe('terminalFontDescriptors', () => {
	it('declares the face as the website does', () => {
		expect(terminalFontDescriptors()).toEqual({
			weight: '400',
			style: 'normal',
			display: 'swap',
			unicodeRange: terminalFont.unicodeRange,
		});
	});
});

describe('registerTerminalFontIn', () => {
	it('registers the bundled WOFF2 bytes under the terminal family and loads them', async () => {
		const { registry, faces, createFace } = fakeFontApi();
		await registerTerminalFontIn(registry, createFace, terminalFontDataUrl);
		expect(faces.map((face) => face.family)).toEqual(['Courier Prime']);
		const [face] = faces;
		expect(new TextDecoder().decode(face?.source.slice(0, 4))).toBe('wOF2');
		expect(face?.descriptors.display).toBe('swap');
		expect(face?.loads).toBe(1);
	});

	it('registers the face only once', async () => {
		const { registry, faces, createFace } = fakeFontApi();
		await registerTerminalFontIn(registry, createFace, terminalFontDataUrl);
		await registerTerminalFontIn(registry, createFace, terminalFontDataUrl);
		expect(faces).toHaveLength(1);
		expect(faces[0]?.loads).toBe(1);
	});

	it('waits for a face registered under the quoted family name', async () => {
		const { registry, faces, createFace } = fakeFontApi();
		registry.add(createFace('"Courier Prime"', new ArrayBuffer(0), {}));
		await registerTerminalFontIn(registry, createFace, terminalFontDataUrl);
		expect(faces).toHaveLength(1);
	});

	it('raises a TerminalFontError when the face cannot be decoded', async () => {
		const { registry, createFace } = fakeFontApi(() => Promise.reject(new Error('bad font')));
		await expect(registerTerminalFontIn(registry, createFace, terminalFontDataUrl)).rejects.toThrow(
			TerminalFontError,
		);
	});

	it('raises a TerminalFontError when the face already registered failed', async () => {
		const { registry, createFace } = fakeFontApi(() => Promise.reject(new Error('bad font')));
		registry.add(createFace('Courier Prime', new ArrayBuffer(0), {}));
		await expect(registerTerminalFontIn(registry, createFace, terminalFontDataUrl)).rejects.toThrow(
			TerminalFontError,
		);
	});

	it('raises a TerminalFontError for a data URL that is not base64, registering nothing', async () => {
		const { registry, faces, createFace } = fakeFontApi();
		await expect(
			registerTerminalFontIn(registry, createFace, 'data:font/woff2,wOF2'),
		).rejects.toThrow(TerminalFontError);
		expect(faces).toEqual([]);
	});
});
