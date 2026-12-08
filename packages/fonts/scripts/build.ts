/**
 * Builds the WOFF2 subsets in `files/` from the original fonts shipped by the
 * npm devDependencies, and copies the licence of each font next to them.
 *
 *   node scripts/build.ts           writes the files
 *   node scripts/build.ts --check   builds in memory and fails when a committed file differs
 *
 * Each subset keeps exactly the code points of its role (`src/subsets.ts`),
 * the copyright, version, trademark and licence names, and no OpenType layout
 * tables: every character maps to one glyph of the shared advance width, which
 * is all a character grid or a glyph atlas needs. TrueType hinting is removed:
 * only Windows applies it, and it would make the terminal file 70 % larger
 * (22.5 kB with hinting, 13.2 kB without).
 *
 * The build stops when an original font lacks a requested code point, when a
 * subset does not map exactly the requested code points with the shared
 * advance width, or when its metrics, family name, version or copyright
 * differ from the metadata exported by `src/index.ts`.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { compress } from 'wawoff2';
import { expandRanges, type FontFile, type FontRoleDefinition, fonts } from '../src/index.ts';
import { subsetFont } from './harfbuzz-subset.ts';
import { type FontReport, inspectFont } from './inspect.ts';

class BuildError extends Error {
	override readonly name = 'BuildError';
}

interface BuildTarget {
	readonly font: FontRoleDefinition;
	readonly file: FontFile;
	/** Module specifier of the original font. */
	readonly source: string;
	/** Module specifier of the original font's licence. */
	readonly licence: string;
	readonly dropTables: readonly string[];
}

/** Copyright, family, subfamily, unique ID, full name, version, PostScript name, trademark, licence and licence URL. */
const NAME_IDS = [0, 1, 2, 3, 4, 5, 6, 7, 13, 14] as const;
const LAYOUT_TABLES = ['GDEF', 'GPOS', 'GSUB'] as const;
const VERTICAL_TABLES = ['vhea', 'vmtx'] as const;

function fileOf(font: FontRoleDefinition, weight: number): FontFile {
	const file = font.files.find((candidate) => candidate.weight === weight);
	if (file === undefined) {
		throw new BuildError(`The ${font.role} font declares no file of weight ${weight}.`);
	}
	return file;
}

const TARGETS: readonly BuildTarget[] = [
	{
		font: fonts.terminal,
		file: fileOf(fonts.terminal, 400),
		source: '@expo-google-fonts/courier-prime/400Regular/CourierPrime_400Regular.ttf',
		licence: '@expo-google-fonts/courier-prime/LICENSE_FONT',
		dropTables: LAYOUT_TABLES,
	},
	{
		font: fonts.rain,
		file: fileOf(fonts.rain, 400),
		source: '@expo-google-fonts/biz-udgothic/400Regular/BIZUDGothic_400Regular.ttf',
		licence: '@expo-google-fonts/biz-udgothic/LICENSE_FONT',
		dropTables: [...LAYOUT_TABLES, ...VERTICAL_TABLES],
	},
	{
		font: fonts.trace,
		file: fileOf(fonts.trace, 400),
		source: '@expo-google-fonts/kosugi-maru/400Regular/KosugiMaru_400Regular.ttf',
		licence: '@expo-google-fonts/kosugi-maru/LICENSE_FONT',
		dropTables: [...LAYOUT_TABLES, ...VERTICAL_TABLES],
	},
];

const FILES_DIRECTORY = new URL('../files/', import.meta.url);

function codePointList(codePoints: readonly number[]): string {
	return codePoints.map((codePoint) => `U+${codePoint.toString(16).toUpperCase()}`).join(', ');
}

/** Copyright strings of some fonts escape parentheses with a backslash. */
function unescapeName(value: string): string {
	return value.replaceAll('\\', '');
}

function verify(target: BuildTarget, requested: readonly number[], report: FontReport): void {
	const { font } = target;
	const label = target.file.fileName;
	const mapped = new Set(report.codePoints);
	const wanted = new Set(requested);
	const missing = requested.filter((codePoint) => !mapped.has(codePoint));
	const extra = report.codePoints.filter((codePoint) => !wanted.has(codePoint));
	if (missing.length > 0 || extra.length > 0) {
		throw new BuildError(
			`${label}: maps ${report.codePoints.length} code points instead of ${requested.length} (missing: ${codePointList(missing)}; extra: ${codePointList(extra)}).`,
		);
	}
	const odd = report.codePoints.filter(
		(codePoint) => report.advances.get(codePoint) !== font.metrics.advance,
	);
	if (odd.length > 0) {
		throw new BuildError(
			`${label}: ${codePointList(odd)} do not have the advance width ${font.metrics.advance}.`,
		);
	}
	const { metrics } = font;
	const comparisons: readonly (readonly [string, number, number])[] = [
		['unitsPerEm', report.unitsPerEm, metrics.unitsPerEm],
		['ascender', report.hhea.ascender, metrics.ascender],
		['descender', report.hhea.descender, metrics.descender],
		['lineGap', report.hhea.lineGap, metrics.lineGap],
		['capHeight', report.capHeight, metrics.capHeight],
		['xHeight', report.xHeight, metrics.xHeight],
	];
	for (const [key, actual, expected] of comparisons) {
		if (actual !== expected) {
			throw new BuildError(`${label}: ${key} is ${actual}, the metadata says ${expected}.`);
		}
	}
	const family = report.names.get(1) ?? '';
	if (family !== font.source.name) {
		throw new BuildError(`${label}: family name "${family}" differs from ${font.source.name}.`);
	}
	const version = report.names.get(5) ?? '';
	if (version !== `Version ${font.source.version}`) {
		throw new BuildError(`${label}: version "${version}" differs from ${font.source.version}.`);
	}
	const copyright = unescapeName(report.names.get(0) ?? '');
	if (copyright !== font.source.copyright) {
		throw new BuildError(`${label}: copyright "${copyright}" differs from the metadata.`);
	}
}

interface BuiltFile {
	readonly fileName: string;
	readonly bytes: Uint8Array;
}

async function build(target: BuildTarget): Promise<BuiltFile[]> {
	const requested = expandRanges(target.font.ranges);
	const original = new Uint8Array(
		await readFile(fileURLToPath(import.meta.resolve(target.source))),
	);
	const originalReport = await inspectFont(original);
	const available = new Set(originalReport.codePoints);
	const absent = requested.filter((codePoint) => !available.has(codePoint));
	if (absent.length > 0) {
		throw new BuildError(`${target.source} lacks ${codePointList(absent)}.`);
	}

	const subset = await subsetFont(original, {
		codePoints: requested,
		nameIds: NAME_IDS,
		dropTables: target.dropTables,
		dropHinting: true,
	});
	// wawoff2 returns a view into its WebAssembly memory, which its next call reuses.
	const woff2 = (await compress(subset)).slice();
	verify(target, requested, await inspectFont(woff2));

	const licence = new Uint8Array(
		await readFile(fileURLToPath(import.meta.resolve(target.licence))),
	);
	return [
		{ fileName: target.file.fileName, bytes: woff2 },
		{ fileName: target.font.source.licenceFile, bytes: licence },
	];
}

function sha256(bytes: Uint8Array): string {
	return createHash('sha256').update(bytes).digest('hex');
}

async function readCommitted(fileName: string): Promise<Uint8Array | undefined> {
	try {
		return new Uint8Array(await readFile(new URL(fileName, FILES_DIRECTORY)));
	} catch (error) {
		if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
			return undefined;
		}
		throw error;
	}
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
	return a.byteLength === b.byteLength && a.every((byte, index) => byte === b[index]);
}

async function main(): Promise<void> {
	const { values } = parseArgs({ options: { check: { type: 'boolean', default: false } } });
	const built: BuiltFile[] = [];
	for (const target of TARGETS) {
		built.push(...(await build(target)));
	}

	const stale: string[] = [];
	if (!values.check) {
		await mkdir(FILES_DIRECTORY, { recursive: true });
	}
	for (const { fileName, bytes } of built) {
		if (values.check) {
			const committed = await readCommitted(fileName);
			if (committed === undefined || !sameBytes(committed, bytes)) {
				stale.push(fileName);
			}
		} else {
			await writeFile(new URL(fileName, FILES_DIRECTORY), bytes);
		}
		process.stdout.write(
			`${fileName.padEnd(36)} ${String(bytes.byteLength).padStart(7)} B  sha256 ${sha256(bytes)}\n`,
		);
	}
	if (stale.length > 0) {
		throw new BuildError(
			`Out of date, run "pnpm --filter @jonathan-about/fonts build": ${stale.join(', ')}.`,
		);
	}
}

try {
	await main();
} catch (error) {
	process.stderr.write(
		`${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}\n`,
	);
	process.exitCode = 1;
}
