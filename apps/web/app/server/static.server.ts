/**
 * Files of the client build (`build/client`), served with the precompressed
 * variants written next to them at build time (`vite-plugins/precompress.ts`).
 *
 * A file with a `.br` or `.gz` sibling is sent compressed when the request
 * accepts the encoding, Brotli first, with the `Content-Type` of the original
 * file, `Content-Encoding` and `Vary: Accept-Encoding`; the compression
 * middleware leaves responses that already carry a `Content-Encoding` as they
 * are. Other files, and requests that accept neither encoding, are served by
 * `express.static`. Hashed files under `/assets/` are immutable; everything
 * else may be cached for an hour. Dot files and directories (`.vite/`) and
 * the variant files themselves (`/assets/entry-abc.js.br`) are never served:
 * requests for them go on to the next handlers.
 */

import { readdir } from 'node:fs/promises';
import { extname, join, relative, sep } from 'node:path';
import express, { type RequestHandler, type Response } from 'express';
import { NON_DOCUMENT_POLICY } from './csp.server.ts';

export type ContentEncoding = 'br' | 'gzip';

/** File suffix of each precompressed variant. */
export const ENCODING_SUFFIXES: Readonly<Record<ContentEncoding, string>> = {
	br: '.br',
	gzip: '.gz',
};

/** Encodings in the order of preference. */
const ENCODINGS: readonly ContentEncoding[] = ['br', 'gzip'];

/** Precompressed variants of a file, by encoding: their paths relative to the build directory. */
export type PrecompressedVariants = Partial<Record<ContentEncoding, string>>;

/** Variants of each file that has one, by URL path (`/assets/entry-abc.js`). */
export type PrecompressedIndex = ReadonlyMap<string, PrecompressedVariants>;

const ASSETS_PREFIX = '/assets/';

/** `Cache-Control` max-age of hashed assets and of every other file, in milliseconds. */
const ASSETS_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;
const FILES_MAX_AGE_MS = 60 * 60 * 1000;

/** Quality of each coding of an `Accept-Encoding` header, by lowercase name. */
function acceptedQualities(header: string): Map<string, number> {
	const qualities = new Map<string, number>();
	for (const part of header.split(',')) {
		const [coding = '', ...parameters] = part.split(';').map((piece) => piece.trim());
		if (coding === '') {
			continue;
		}
		let quality = 1;
		for (const parameter of parameters) {
			const match = /^q=([0-9.]+)$/i.exec(parameter);
			if (match?.[1] !== undefined) {
				const value = Number(match[1]);
				quality = Number.isFinite(value) ? value : 0;
			}
		}
		qualities.set(coding.toLowerCase(), quality);
	}
	return qualities;
}

/**
 * The encoding to send among `available`: Brotli when the request accepts
 * it, then gzip; `null` for the original file. A coding with `q=0` is not
 * accepted; `*` stands for codings the header does not name.
 */
export function preferredEncoding(
	acceptEncoding: string | undefined,
	available: readonly ContentEncoding[],
): ContentEncoding | null {
	if (acceptEncoding === undefined) {
		return null;
	}
	const qualities = acceptedQualities(acceptEncoding);
	const wildcard = qualities.get('*') ?? 0;
	for (const encoding of ENCODINGS) {
		const quality =
			qualities.get(encoding) ?? (encoding === 'gzip' ? qualities.get('x-gzip') : undefined);
		if (available.includes(encoding) && (quality ?? wildcard) > 0) {
			return encoding;
		}
	}
	return null;
}

function isHidden(path: string): boolean {
	return path.split(sep).some((segment) => segment.startsWith('.'));
}

/** Lists the precompressed variants under `directory`, skipping dot files and directories. */
export async function indexPrecompressed(directory: string): Promise<PrecompressedIndex> {
	const index = new Map<string, PrecompressedVariants>();
	const entries = await readdir(directory, { recursive: true, withFileTypes: true });
	for (const entry of entries) {
		if (!entry.isFile()) {
			continue;
		}
		const path = relative(directory, join(entry.parentPath, entry.name));
		if (isHidden(path)) {
			continue;
		}
		for (const encoding of ENCODINGS) {
			const suffix = ENCODING_SUFFIXES[encoding];
			if (path.endsWith(suffix)) {
				const urlPath = `/${path.slice(0, -suffix.length).split(sep).join('/')}`;
				const variants = index.get(urlPath) ?? {};
				index.set(urlPath, { ...variants, [encoding]: path.split(sep).join('/') });
			}
		}
	}
	return index;
}

function setNonDocumentPolicy(response: Response): void {
	response.setHeader('Content-Security-Policy', NON_DOCUMENT_POLICY);
}

function maxAge(path: string): number {
	return path.startsWith(ASSETS_PREFIX) ? ASSETS_MAX_AGE_MS : FILES_MAX_AGE_MS;
}

/**
 * Serves the precompressed variant of a file of `directory` when there is one
 * the request accepts.
 */
export function precompressedFiles(directory: string, index: PrecompressedIndex): RequestHandler {
	return (request, response, next) => {
		if (request.method !== 'GET' && request.method !== 'HEAD') {
			next();
			return;
		}
		const variants = index.get(request.path);
		if (variants === undefined) {
			next();
			return;
		}
		response.vary('Accept-Encoding');
		const available = ENCODINGS.filter((encoding) => variants[encoding] !== undefined);
		const encoding = preferredEncoding(request.get('Accept-Encoding'), available);
		const file = encoding === null ? undefined : variants[encoding];
		if (encoding === null || file === undefined) {
			next();
			return;
		}
		response.type(extname(request.path));
		response.setHeader('Content-Encoding', encoding);
		setNonDocumentPolicy(response);
		const immutable = request.path.startsWith(ASSETS_PREFIX);
		response.sendFile(
			file,
			{
				root: directory,
				maxAge: maxAge(request.path),
				immutable,
				acceptRanges: false,
				dotfiles: 'deny',
			},
			(error: (Error & { code?: string }) | undefined) => {
				if (error === undefined || response.headersSent) {
					return;
				}
				response.removeHeader('Content-Encoding');
				if (error.code === 'ENOENT') {
					next();
				} else {
					next(error);
				}
			},
		);
	};
}

/** URL paths of the variant files of `index` (`/assets/entry-abc.js.br`). */
function variantPaths(index: PrecompressedIndex): ReadonlySet<string> {
	const paths = new Set<string>();
	for (const variants of index.values()) {
		for (const encoding of ENCODINGS) {
			const file = variants[encoding];
			if (file !== undefined) {
				paths.add(`/${file}`);
			}
		}
	}
	return paths;
}

/** `path` with its percent-encodings decoded, as `express.static` reads it; `null` when malformed. */
function decodedPath(path: string): string | null {
	try {
		return decodeURIComponent(path);
	} catch {
		return null;
	}
}

/** Every file of the client build: precompressed variants first, then the files themselves. */
export async function clientFiles(directory: string): Promise<express.Router> {
	const index = await indexPrecompressed(directory);
	const variants = variantPaths(index);
	const router = express.Router();
	router.use((request, _response, next) => {
		const path = decodedPath(request.path);
		if (path !== null && variants.has(path)) {
			next('router');
		} else {
			next();
		}
	});
	router.use(precompressedFiles(directory, index));
	router.use(
		'/assets',
		express.static(join(directory, 'assets'), {
			immutable: true,
			maxAge: ASSETS_MAX_AGE_MS,
			index: false,
			redirect: false,
			setHeaders: setNonDocumentPolicy,
		}),
	);
	router.use(
		express.static(directory, {
			maxAge: FILES_MAX_AGE_MS,
			index: false,
			redirect: false,
			setHeaders: setNonDocumentPolicy,
		}),
	);
	return router;
}
