/**
 * Compressed size of the JavaScript that each page of the built website loads
 * with the document, framework included, against the budget of 100 kB.
 *
 * Usage: `node scripts/bundle-size.ts` after `pnpm build`.
 *
 * For each page route of React Router's browser manifest, the script sums the
 * entry module, the root and page route modules, every module they import
 * statically and the manifest itself, each compressed on its own with Brotli
 * (quality 11) and gzip (level 9). Modules loaded on demand (the visual
 * editing of the preview, the intro engine) are not part of a page's load and
 * are not counted. The exit status is 1 when a page is over the budget.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

/** Budget of compressed first-party JavaScript per page, in bytes (1 kB = 1000 bytes). */
const BUDGET_BYTES = 100_000;

const CLIENT_DIRECTORY = new URL('../build/client/', import.meta.url);

interface ManifestRoute {
	readonly id: string;
	readonly parentId: string | null;
	readonly path: string | null;
	readonly index: boolean;
	readonly module: string;
	readonly imports: readonly string[];
	readonly hasDefaultExport: boolean;
}

interface BrowserManifest {
	readonly entry: { readonly module: string; readonly imports: readonly string[] };
	readonly routes: ReadonlyMap<string, ManifestRoute>;
}

class ManifestError extends Error {
	override readonly name = 'ManifestError';
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringOf(value: unknown, path: string): string {
	if (typeof value !== 'string') {
		throw new ManifestError(`${path} is not a string`);
	}
	return value;
}

function stringsOf(value: unknown, path: string): readonly string[] {
	if (value === undefined) {
		return [];
	}
	if (!Array.isArray(value)) {
		throw new ManifestError(`${path} is not a list`);
	}
	return value.map((item, index) => stringOf(item, `${path}[${index}]`));
}

function parseManifest(source: string): BrowserManifest {
	const json = /^window\.__reactRouterManifest=(.*);?\s*$/s.exec(source)?.[1]?.replace(/;\s*$/, '');
	if (json === undefined) {
		throw new ManifestError('the manifest module has an unexpected form');
	}
	const raw: unknown = JSON.parse(json);
	if (!isRecord(raw) || !isRecord(raw.entry) || !isRecord(raw.routes)) {
		throw new ManifestError('the manifest has no entry or no routes');
	}
	const routes = new Map<string, ManifestRoute>();
	for (const [id, route] of Object.entries(raw.routes)) {
		if (!isRecord(route)) {
			throw new ManifestError(`route ${id} is not an object`);
		}
		routes.set(id, {
			id,
			parentId: route.parentId === undefined ? null : stringOf(route.parentId, `${id}.parentId`),
			path: route.path === undefined ? null : stringOf(route.path, `${id}.path`),
			index: route.index === true,
			module: stringOf(route.module, `${id}.module`),
			imports: stringsOf(route.imports, `${id}.imports`),
			hasDefaultExport: route.hasDefaultExport === true,
		});
	}
	return {
		entry: {
			module: stringOf(raw.entry.module, 'entry.module'),
			imports: stringsOf(raw.entry.imports, 'entry.imports'),
		},
		routes,
	};
}

/** The route and its ancestors, from the root down. */
function routeChain(manifest: BrowserManifest, route: ManifestRoute): ManifestRoute[] {
	const chain: ManifestRoute[] = [];
	let current: ManifestRoute | undefined = route;
	while (current !== undefined) {
		chain.unshift(current);
		current = current.parentId === null ? undefined : manifest.routes.get(current.parentId);
	}
	return chain;
}

function urlPath(manifest: BrowserManifest, route: ManifestRoute): string {
	const segments = routeChain(manifest, route)
		.map((entry) => entry.path ?? '')
		.filter((segment) => segment !== '');
	return `/${segments.join('/')}`;
}

interface Sizes {
	readonly brotli: number;
	readonly gzip: number;
}

const sizeCache = new Map<string, Sizes>();

function compressedSizes(assetPath: string): Sizes {
	const cached = sizeCache.get(assetPath);
	if (cached !== undefined) {
		return cached;
	}
	const content = readFileSync(new URL(`.${assetPath}`, CLIENT_DIRECTORY));
	const sizes = {
		brotli: brotliCompressSync(content, {
			params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
		}).length,
		gzip: gzipSync(content, { level: 9 }).length,
	};
	sizeCache.set(assetPath, sizes);
	return sizes;
}

function kilobytes(bytes: number): string {
	return (bytes / 1000).toFixed(1);
}

const assetsDirectory = new URL('assets/', CLIENT_DIRECTORY);
const manifestFile = readdirSync(assetsDirectory).find((name) => /^manifest-.+\.js$/.test(name));
if (manifestFile === undefined) {
	throw new ManifestError('build/client/assets has no manifest; run the build first');
}
const manifestPath = `/assets/${manifestFile}`;
const manifest = parseManifest(readFileSync(new URL(manifestFile, assetsDirectory), 'utf8'));

const rows: string[] = [];
let overBudget = false;
for (const route of manifest.routes.values()) {
	if (!route.hasDefaultExport || route.id === 'root') {
		continue;
	}
	const files = new Set<string>([manifestPath, manifest.entry.module, ...manifest.entry.imports]);
	for (const entry of routeChain(manifest, route)) {
		files.add(entry.module);
		for (const file of entry.imports) {
			files.add(file);
		}
	}
	let brotli = 0;
	let gzip = 0;
	for (const file of files) {
		const sizes = compressedSizes(file);
		brotli += sizes.brotli;
		gzip += sizes.gzip;
	}
	const over = brotli > BUDGET_BYTES;
	overBudget ||= over;
	const path = route.path === '*' ? '(not found)' : urlPath(manifest, route);
	rows.push(
		`| ${path} | ${files.size} | ${kilobytes(brotli)} | ${kilobytes(gzip)} | ${over ? 'over' : 'within'} |`,
	);
}

process.stdout.write(
	[
		`Budget: ${kilobytes(BUDGET_BYTES)} kB of Brotli-compressed JavaScript per page.`,
		'',
		'| Page | Files | Brotli (kB) | gzip (kB) | Budget |',
		'| --- | ---: | ---: | ---: | --- |',
		...rows,
		'',
	].join('\n'),
);
process.exitCode = overBudget ? 1 : 0;
