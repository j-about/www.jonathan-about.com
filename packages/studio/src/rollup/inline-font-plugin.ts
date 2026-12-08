/**
 * Rollup plugin, for the `extension.config.js` of an extension, that bundles
 * font files imported with the `?inline` suffix as `data:` URLs, as Vite does.
 *
 * The Extensions SDK builds app extensions with Rollup and no asset plugin,
 * and the Studio serves each extension as a single script, so a font must be
 * part of the script itself.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { extname } from 'node:path';

const INLINE_SUFFIX = '?inline';

/** Media types of the font files the plugin inlines, by extension. */
export const FONT_MEDIA_TYPES: Readonly<Record<string, string>> = {
	'.woff2': 'font/woff2',
};

/** The Rollup plugin hooks this plugin implements. */
export interface InlineFontPlugin {
	readonly name: string;
	resolveId(source: string, importer: string | undefined): string | null;
	load(id: string): string | null;
}

/** Error raised when an inlined font cannot be resolved or read. */
export class InlineFontError extends Error {
	override readonly name = 'InlineFontError';
}

function mediaTypeOf(path: string): string | undefined {
	return FONT_MEDIA_TYPES[extname(path)];
}

/** Module source exporting the file at `path` as a base64 `data:` URL. */
export function inlineFontModule(path: string): string {
	const mediaType = mediaTypeOf(path);
	if (mediaType === undefined) {
		throw new InlineFontError(`${path} is not a font file the plugin can inline.`);
	}
	const dataUrl = `data:${mediaType};base64,${readFileSync(path).toString('base64')}`;
	return `export default ${JSON.stringify(dataUrl)};\n`;
}

export function inlineFontPlugin(): InlineFontPlugin {
	return {
		name: 'jonathan-about-inline-font',
		resolveId(source, importer) {
			if (!source.endsWith(INLINE_SUFFIX) || importer === undefined) {
				return null;
			}
			const specifier = source.slice(0, -INLINE_SUFFIX.length);
			if (mediaTypeOf(specifier) === undefined) {
				return null;
			}
			try {
				return `${createRequire(importer).resolve(specifier)}${INLINE_SUFFIX}`;
			} catch (cause) {
				throw new InlineFontError(`Cannot resolve ${specifier} from ${importer}.`, { cause });
			}
		},
		load(id) {
			if (!id.endsWith(INLINE_SUFFIX)) {
				return null;
			}
			const path = id.slice(0, -INLINE_SUFFIX.length);
			return mediaTypeOf(path) === undefined ? null : inlineFontModule(path);
		},
	};
}
