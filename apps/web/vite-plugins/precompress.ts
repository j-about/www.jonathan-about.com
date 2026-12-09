/**
 * Vite plugin of the client build that writes a Brotli (quality 11) and a
 * gzip (level 9) variant next to every text file of the output directory
 * (scripts, stylesheets, SVG, JSON, text and XML), so that the server sends
 * them without compressing on each request (`app/server/static.server.ts`).
 * Fonts are WOFF2, already compressed, and are left as they are. A variant
 * that would not be smaller than its file is not written. Dot directories
 * (`.vite/`, the manifest) are not served and are skipped.
 */

import { readdir, readFile, writeFile } from 'node:fs/promises';
import { extname, join, relative, sep } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';
import type { Plugin } from 'vite';

/** Extensions of the files that get precompressed variants. */
export const PRECOMPRESSED_EXTENSIONS: ReadonlySet<string> = new Set([
	'.js',
	'.mjs',
	'.css',
	'.svg',
	'.json',
	'.txt',
	'.xml',
]);

const brotli = promisify(brotliCompress);
const gzipAsync = promisify(gzip);

export function brotliVariant(content: Buffer): Promise<Buffer> {
	return brotli(content, {
		params: {
			[constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
			[constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
			[constants.BROTLI_PARAM_SIZE_HINT]: content.length,
		},
	});
}

export function gzipVariant(content: Buffer): Promise<Buffer> {
	return gzipAsync(content, { level: constants.Z_BEST_COMPRESSION });
}

/** Files of `directory` that get variants, outside dot directories. */
async function compressibleFiles(directory: string): Promise<string[]> {
	const entries = await readdir(directory, { recursive: true, withFileTypes: true });
	return entries
		.filter((entry) => entry.isFile())
		.map((entry) => join(entry.parentPath, entry.name))
		.filter(
			(file) =>
				PRECOMPRESSED_EXTENSIONS.has(extname(file)) &&
				!relative(directory, file)
					.split(sep)
					.some((segment) => segment.startsWith('.')),
		);
}

/** Writes the variants of every compressible file of `directory`. */
export async function precompressDirectory(directory: string): Promise<void> {
	const files = await compressibleFiles(directory);
	await Promise.all(
		files.map(async (file) => {
			const content = await readFile(file);
			const [br, gz] = await Promise.all([brotliVariant(content), gzipVariant(content)]);
			await Promise.all([
				br.length < content.length ? writeFile(`${file}.br`, br) : null,
				gz.length < content.length ? writeFile(`${file}.gz`, gz) : null,
			]);
		}),
	);
}

export function precompress(): Plugin {
	return {
		name: 'jonathan-about:precompress',
		apply: 'build',
		applyToEnvironment: (environment) => environment.config.consumer === 'client',
		async writeBundle(outputOptions) {
			const directory = outputOptions.dir;
			if (directory === undefined) {
				this.error('The client build has no output directory');
			}
			await precompressDirectory(directory);
		},
	};
}
