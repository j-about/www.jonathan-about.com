/**
 * The manifest of the client build (`build/client/.vite/manifest.json`):
 * which files the browser loads for the client entry.
 *
 * The entry and the chunks it imports statically, transitively, are what
 * every page loads before it is interactive: the document references them as
 * module preloads and bootstrap module, and the bundle budget
 * (`scripts/bundle-size.ts`) measures them. Dynamically imported chunks are
 * loaded on demand and belong to neither.
 */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Manifest key of the client entry: its path from the application root. */
export const CLIENT_ENTRY = 'app/entry.client.tsx';

/**
 * Manifest key of the intro engine, which the client entry imports on demand
 * (`app/lib/intro-loader.ts`): the path of the package's entry from the
 * application root.
 */
export const INTRO_ENTRY = '../../packages/intro/src/index.ts';

/** Path of the manifest, relative to the client build directory. */
export const MANIFEST_PATH = '.vite/manifest.json';

export interface ManifestChunk {
	/** Path of the emitted file, relative to the client build directory. */
	readonly file: string;
	readonly imports: readonly string[];
	readonly dynamicImports: readonly string[];
	readonly css: readonly string[];
}

export type ClientManifest = ReadonlyMap<string, ManifestChunk>;

export class ManifestError extends Error {
	override readonly name = 'ManifestError';
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringList(value: unknown, field: string, key: string): readonly string[] {
	if (value === undefined) {
		return [];
	}
	if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
		throw new ManifestError(`Manifest entry ${key}: ${field} is not a list of strings`);
	}
	return value;
}

/** Validates the parsed JSON of a Vite manifest. */
export function parseClientManifest(value: unknown): ClientManifest {
	if (!isRecord(value)) {
		throw new ManifestError('The manifest is not a JSON object');
	}
	const manifest = new Map<string, ManifestChunk>();
	for (const [key, chunk] of Object.entries(value)) {
		if (!isRecord(chunk) || typeof chunk.file !== 'string') {
			throw new ManifestError(`Manifest entry ${key} has no file`);
		}
		manifest.set(key, {
			file: chunk.file,
			imports: stringList(chunk.imports, 'imports', key),
			dynamicImports: stringList(chunk.dynamicImports, 'dynamicImports', key),
			css: stringList(chunk.css, 'css', key),
		});
	}
	return manifest;
}

export async function readClientManifest(clientDirectory: string): Promise<ClientManifest> {
	const text = await readFile(join(clientDirectory, MANIFEST_PATH), 'utf8');
	return parseClientManifest(JSON.parse(text));
}

/**
 * Files of `entry` and of the chunks it imports statically, transitively:
 * the entry first, then each chunk once, in import order.
 */
export function staticImportFiles(manifest: ClientManifest, entry: string): readonly string[] {
	const files: string[] = [];
	const visited = new Set<string>();
	const visit = (key: string): void => {
		if (visited.has(key)) {
			return;
		}
		visited.add(key);
		const chunk = manifest.get(key);
		if (chunk === undefined) {
			throw new ManifestError(`The manifest has no entry ${key}`);
		}
		files.push(chunk.file);
		for (const imported of chunk.imports) {
			visit(imported);
		}
	};
	visit(entry);
	return files;
}

/**
 * Scripts of the document: the bootstrap module and the module preloads of
 * its imports, and the modules of the intro engine, which the gate preloads
 * at low priority once it is interactive (`app/lib/intro-host.ts`).
 */
export interface DocumentScripts {
	readonly bootstrapModules: readonly string[];
	readonly modulePreloads: readonly string[];
	/** The engine's chunk and the chunks it imports; empty when the client entry does not import it. */
	readonly introModules: readonly string[];
}

/** Scripts of the document for a production build served from `/`. */
export function documentScripts(manifest: ClientManifest): DocumentScripts {
	const [entry, ...imports] = staticImportFiles(manifest, CLIENT_ENTRY).map((file) => `/${file}`);
	if (entry === undefined) {
		throw new ManifestError(`The manifest has no entry ${CLIENT_ENTRY}`);
	}
	const importsIntro = manifest.get(CLIENT_ENTRY)?.dynamicImports.includes(INTRO_ENTRY) === true;
	return {
		bootstrapModules: [entry],
		modulePreloads: imports,
		introModules: importsIntro
			? staticImportFiles(manifest, INTRO_ENTRY).map((file) => `/${file}`)
			: [],
	};
}
