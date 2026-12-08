/**
 * Typed binding of the HarfBuzz subsetter (hb-subset) compiled to
 * WebAssembly by the harfbuzzjs package (`dist/harfbuzz-subset.wasm`).
 *
 * The module has no imports; its exports are the C functions of
 * `hb-subset.h`, `hb-face.h`, `hb-blob.h` and `hb-set.h`, which take and
 * return pointers into the module's linear memory. `subsetFont` copies the
 * font into that memory, configures a subset input, runs `hb_subset_or_fail`
 * and copies the resulting font back out, freeing every HarfBuzz object on
 * every path.
 */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

/** Values of `hb_subset_sets_t`. */
const SubsetSet = {
	dropTableTag: 3,
	nameId: 4,
	layoutFeatureTag: 6,
} as const;

/** Values of `hb_subset_flags_t`. */
const SubsetFlag = {
	noHinting: 0x0001,
} as const;

/** `HB_MEMORY_MODE_WRITABLE`: HarfBuzz may use the font data in place. */
const MEMORY_MODE_WRITABLE = 2;

const FUNCTION_NAMES = [
	'_initialize',
	'malloc',
	'free',
	'hb_blob_create',
	'hb_blob_destroy',
	'hb_blob_get_data',
	'hb_blob_get_length',
	'hb_face_create',
	'hb_face_destroy',
	'hb_face_reference_blob',
	'hb_set_add',
	'hb_set_clear',
	'hb_subset_input_create_or_fail',
	'hb_subset_input_destroy',
	'hb_subset_input_unicode_set',
	'hb_subset_input_set',
	'hb_subset_input_get_flags',
	'hb_subset_input_set_flags',
	'hb_subset_or_fail',
] as const;

type FunctionName = (typeof FUNCTION_NAMES)[number];
type NativeFunction = (...args: number[]) => number;
type HarfBuzzSubset = Readonly<Record<FunctionName, NativeFunction>> & {
	readonly memory: WebAssembly.Memory;
};

export class SubsetError extends Error {
	override readonly name = 'SubsetError';
}

export interface SubsetOptions {
	/** Code points to keep; the glyphs they map to are kept, plus `.notdef`. */
	readonly codePoints: readonly number[];
	/** Name IDs kept in the `name` table. */
	readonly nameIds: readonly number[];
	/** Tables removed from the subset, for example `GSUB`. */
	readonly dropTables: readonly string[];
	/** Removes the TrueType instructions (`fpgm`, `prep`, `cvt `, glyph programs). */
	readonly dropHinting: boolean;
}

function tag(name: string): number {
	if (!/^[\x20-\x7e]{4}$/.test(name)) {
		throw new SubsetError(`"${name}" is not a four-character OpenType tag.`);
	}
	return (
		((name.charCodeAt(0) << 24) |
			(name.charCodeAt(1) << 16) |
			(name.charCodeAt(2) << 8) |
			name.charCodeAt(3)) >>>
		0
	);
}

function bind(exports: WebAssembly.Exports): HarfBuzzSubset {
	const memory = exports.memory;
	if (!(memory instanceof WebAssembly.Memory)) {
		throw new SubsetError('harfbuzz-subset.wasm does not export its memory.');
	}
	const functions: Partial<Record<FunctionName, NativeFunction>> = {};
	for (const name of FUNCTION_NAMES) {
		const value = exports[name];
		if (typeof value !== 'function') {
			throw new SubsetError(`harfbuzz-subset.wasm does not export ${name}.`);
		}
		functions[name] = (...args: number[]): number => {
			const result: unknown = value(...args);
			return typeof result === 'number' ? result : 0;
		};
	}
	const complete = (
		candidate: Partial<Record<FunctionName, NativeFunction>>,
	): candidate is Record<FunctionName, NativeFunction> =>
		FUNCTION_NAMES.every((name) => candidate[name] !== undefined);
	if (!complete(functions)) {
		throw new SubsetError('harfbuzz-subset.wasm is missing exports.');
	}
	return { ...functions, memory };
}

let loaded: Promise<HarfBuzzSubset> | undefined;

function load(): Promise<HarfBuzzSubset> {
	loaded ??= (async () => {
		const path = fileURLToPath(import.meta.resolve('harfbuzzjs/dist/harfbuzz-subset.wasm'));
		const { instance } = await WebAssembly.instantiate(await readFile(path));
		const harfBuzz = bind(instance.exports);
		harfBuzz._initialize();
		return harfBuzz;
	})();
	return loaded;
}

/** Subsets a TrueType or OpenType font and returns the subset as an SFNT font. */
export async function subsetFont(font: Uint8Array, options: SubsetOptions): Promise<Uint8Array> {
	const hb = await load();
	const fontPointer = hb.malloc(font.byteLength);
	if (fontPointer === 0) {
		throw new SubsetError('Out of WebAssembly memory while copying the font.');
	}
	new Uint8Array(hb.memory.buffer, fontPointer, font.byteLength).set(font);

	const blob = hb.hb_blob_create(fontPointer, font.byteLength, MEMORY_MODE_WRITABLE, 0, 0);
	const face = hb.hb_face_create(blob, 0);
	hb.hb_blob_destroy(blob);
	const input = hb.hb_subset_input_create_or_fail();
	let subset = 0;
	try {
		if (input === 0) {
			throw new SubsetError('hb_subset_input_create_or_fail failed.');
		}

		const unicodes = hb.hb_subset_input_unicode_set(input);
		hb.hb_set_clear(unicodes);
		for (const codePoint of options.codePoints) {
			hb.hb_set_add(unicodes, codePoint);
		}

		const nameIds = hb.hb_subset_input_set(input, SubsetSet.nameId);
		hb.hb_set_clear(nameIds);
		for (const nameId of options.nameIds) {
			hb.hb_set_add(nameIds, nameId);
		}

		const layoutFeatures = hb.hb_subset_input_set(input, SubsetSet.layoutFeatureTag);
		hb.hb_set_clear(layoutFeatures);

		const dropTables = hb.hb_subset_input_set(input, SubsetSet.dropTableTag);
		for (const table of options.dropTables) {
			hb.hb_set_add(dropTables, tag(table));
		}

		if (options.dropHinting) {
			hb.hb_subset_input_set_flags(
				input,
				hb.hb_subset_input_get_flags(input) | SubsetFlag.noHinting,
			);
		}

		subset = hb.hb_subset_or_fail(face, input);
		if (subset === 0) {
			throw new SubsetError('hb_subset_or_fail failed: the font could not be subset.');
		}

		const result = hb.hb_face_reference_blob(subset);
		try {
			const length = hb.hb_blob_get_length(result);
			const data = hb.hb_blob_get_data(result, 0);
			if (length === 0 || data === 0) {
				throw new SubsetError('hb_subset_or_fail produced an empty font.');
			}
			return new Uint8Array(hb.memory.buffer, data, length).slice();
		} finally {
			hb.hb_blob_destroy(result);
		}
	} finally {
		if (subset !== 0) {
			hb.hb_face_destroy(subset);
		}
		if (input !== 0) {
			hb.hb_subset_input_destroy(input);
		}
		hb.hb_face_destroy(face);
		hb.free(fontPointer);
	}
}
