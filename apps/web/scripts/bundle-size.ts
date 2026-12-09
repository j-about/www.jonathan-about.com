/**
 * Compressed size of the JavaScript that each page of the built website loads
 * with the document, framework included, against the budget of 100 kB.
 *
 * Usage: `node scripts/bundle-size.ts` after `pnpm build`.
 *
 * Every page of the route table (`app/routes.ts`) loads the same scripts:
 * the client entry of the Vite manifest (`build/client/.vite/manifest.json`)
 * and every chunk it imports statically, transitively. Each file is
 * compressed on its own with Brotli (quality 11) and gzip (level 9), and the
 * sizes are summed. Chunks loaded on demand (dynamic imports: the visual
 * editing of the preview, the intro engine) are not part of a page's load and
 * are not counted. The exit status is 1 when a page is over the budget.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { ROUTES } from '../app/routes.ts';
import {
	CLIENT_ENTRY,
	readClientManifest,
	staticImportFiles,
} from '../app/server/client-manifest.server.ts';

/** Budget of compressed first-party JavaScript per page, in bytes (1 kB = 1000 bytes). */
const BUDGET_BYTES = 100_000;

const CLIENT_DIRECTORY = fileURLToPath(new URL('../build/client/', import.meta.url));

interface Sizes {
	readonly brotli: number;
	readonly gzip: number;
}

function compressedSizes(file: string): Sizes {
	const content = readFileSync(join(CLIENT_DIRECTORY, file));
	return {
		brotli: brotliCompressSync(content, {
			params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
		}).length,
		gzip: gzipSync(content, { level: 9 }).length,
	};
}

function kilobytes(bytes: number): string {
	return (bytes / 1000).toFixed(1);
}

const manifest = await readClientManifest(CLIENT_DIRECTORY);
const files = staticImportFiles(manifest, CLIENT_ENTRY);
let brotli = 0;
let gzip = 0;
for (const file of files) {
	const sizes = compressedSizes(file);
	brotli += sizes.brotli;
	gzip += sizes.gzip;
}
const over = brotli > BUDGET_BYTES;

const rows = ROUTES.map((route) => {
	const page = route.path === '*' ? '(not found)' : route.path;
	return `| ${page} | ${files.length} | ${kilobytes(brotli)} | ${kilobytes(gzip)} | ${over ? 'over' : 'within'} |`;
});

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
process.exitCode = over ? 1 : 0;
