/**
 * Reads the facts the build and the tests check about a font: its character
 * map, the advance width of every mapped glyph, its vertical metrics as each
 * platform reads them, its names and its table directory.
 *
 * WOFF2 input is decompressed with wawoff2 first; HarfBuzz (harfbuzzjs) reads
 * the resulting SFNT font. Vertical metrics are read from the raw `hhea` and
 * `OS/2` tables, because browsers choose between them per platform.
 */
import * as hb from 'harfbuzzjs';
import { decompress } from 'wawoff2';

export class FontInspectionError extends Error {
	override readonly name = 'FontInspectionError';
}

export interface LineMetrics {
	readonly ascender: number;
	/** Negative: distance below the baseline. */
	readonly descender: number;
	readonly lineGap: number;
}

export interface FontReport {
	/** Container of the input: WOFF2, or a bare SFNT (TrueType, OpenType) font. */
	readonly format: 'woff2' | 'sfnt';
	readonly unitsPerEm: number;
	/** Mapped code points in increasing order. */
	readonly codePoints: readonly number[];
	/** Advance width of the glyph of each mapped code point, in font units. */
	readonly advances: ReadonlyMap<number, number>;
	/** Metrics of the `hhea` table (macOS, iOS, Android, Linux). */
	readonly hhea: LineMetrics;
	/** Typographic metrics of the `OS/2` table (Windows when `useTypoMetrics` is set). */
	readonly typo: LineMetrics;
	/** Windows metrics of the `OS/2` table (Windows otherwise), as ascender, negative descender and no gap. */
	readonly win: LineMetrics;
	/** `USE_TYPO_METRICS` bit of `OS/2.fsSelection`. */
	readonly useTypoMetrics: boolean;
	readonly capHeight: number;
	readonly xHeight: number;
	/** English (or first available) string of each name ID. */
	readonly names: ReadonlyMap<number, string>;
	/** Tags of the tables of the SFNT font, in directory order. */
	readonly tables: readonly string[];
}

const WOFF2_SIGNATURE = 0x774f4632;

function table(face: hb.Face, tag: string, minimumLength: number): DataView {
	const data = face.referenceTable(tag);
	if (data === undefined || data.byteLength < minimumLength) {
		throw new FontInspectionError(`The font has no complete ${tag} table.`);
	}
	return new DataView(data.buffer, data.byteOffset, data.byteLength);
}

function tableTags(font: Uint8Array): string[] {
	const view = new DataView(font.buffer, font.byteOffset, font.byteLength);
	if (font.byteLength < 12) {
		throw new FontInspectionError('The font is shorter than an SFNT header.');
	}
	const count = view.getUint16(4);
	if (font.byteLength < 12 + count * 16) {
		throw new FontInspectionError('The SFNT table directory is truncated.');
	}
	const tags: string[] = [];
	for (let index = 0; index < count; index += 1) {
		const offset = 12 + index * 16;
		tags.push(String.fromCharCode(...font.subarray(offset, offset + 4)));
	}
	return tags;
}

function englishNames(face: hb.Face): Map<number, string> {
	const names = new Map<number, string>();
	const entries = face.listNames();
	for (const { nameId, language } of entries) {
		if (!names.has(nameId) || language.startsWith('en')) {
			names.set(nameId, face.getName(nameId, language));
		}
	}
	return names;
}

/** Inspects a WOFF2 or SFNT (TrueType, OpenType) font. */
export async function inspectFont(bytes: Uint8Array): Promise<FontReport> {
	if (bytes.byteLength < 4) {
		throw new FontInspectionError('The font is empty.');
	}
	const signature = new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0);
	const format = signature === WOFF2_SIGNATURE ? 'woff2' : 'sfnt';
	// wawoff2 returns a view into its WebAssembly memory, which its next call reuses.
	const sfnt = format === 'woff2' ? (await decompress(bytes)).slice() : bytes;

	const face = new hb.Face(new hb.Blob(sfnt));
	const font = new hb.Font(face);

	const codePoints = Array.from(face.collectUnicodes()).sort((a, b) => a - b);
	const advances = new Map<number, number>();
	for (const codePoint of codePoints) {
		const glyph = font.glyph(codePoint);
		if (glyph === undefined) {
			throw new FontInspectionError(`U+${codePoint.toString(16)} is mapped to no glyph.`);
		}
		advances.set(codePoint, font.glyphHAdvance(glyph));
	}

	const hhea = table(face, 'hhea', 10);
	const os2 = table(face, 'OS/2', 90);
	const fsSelection = os2.getUint16(62);

	return {
		format,
		unitsPerEm: face.upem,
		codePoints,
		advances,
		hhea: {
			ascender: hhea.getInt16(4),
			descender: hhea.getInt16(6),
			lineGap: hhea.getInt16(8),
		},
		typo: {
			ascender: os2.getInt16(68),
			descender: os2.getInt16(70),
			lineGap: os2.getInt16(72),
		},
		win: {
			ascender: os2.getUint16(74),
			descender: -os2.getUint16(76),
			lineGap: 0,
		},
		useTypoMetrics: (fsSelection & (1 << 7)) !== 0,
		xHeight: os2.getInt16(86),
		capHeight: os2.getInt16(88),
		names: englishNames(face),
		tables: tableTags(sfnt),
	};
}
