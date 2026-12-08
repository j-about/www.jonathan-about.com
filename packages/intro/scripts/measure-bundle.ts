/**
 * Builds the intro as a Vite library (in memory, nothing is written) and
 * prints the raw, gzip and brotli sizes of the chunk.
 *
 * Library mode inlines the font files as data URLs; the website's build
 * emits them as separate files instead, so the script also reports the
 * chunk without them (each data URL replaced by a short file name).
 *
 * Usage: pnpm --filter @jonathan-about/intro measure:bundle
 */
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { build } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const DATA_URL = /data:font\/woff2;base64,[A-Za-z0-9+/=]+/g;

interface Sizes {
	readonly raw: number;
	readonly gzip: number;
	readonly brotli: number;
}

function sizes(code: string): Sizes {
	const bytes = Buffer.from(code);
	return {
		raw: bytes.length,
		gzip: gzipSync(bytes, { level: 9 }).length,
		brotli: brotliCompressSync(bytes, {
			params: { [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY },
		}).length,
	};
}

const result = await build({
	configFile: false,
	root,
	logLevel: 'warn',
	build: {
		write: false,
		minify: true,
		lib: { entry: 'src/index.ts', formats: ['es'], fileName: 'intro' },
	},
});

const outputs = Array.isArray(result) ? result : [result];
const report: Record<string, { withFonts: Sizes; withoutFonts: Sizes; inlinedFonts: number }> = {};
for (const output of outputs) {
	if (!('output' in output)) {
		throw new Error('The build returned a watcher.');
	}
	for (const chunk of output.output) {
		if (chunk.type !== 'chunk') {
			continue;
		}
		const fonts = chunk.code.match(DATA_URL) ?? [];
		report[chunk.fileName] = {
			withFonts: sizes(chunk.code),
			withoutFonts: sizes(chunk.code.replace(DATA_URL, 'font.woff2')),
			inlinedFonts: fonts.length,
		};
	}
}
process.stdout.write(`${JSON.stringify(report, null, '\t')}\n`);
