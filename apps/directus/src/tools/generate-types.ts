/**
 * Writes `packages/shared/src/generated/content.ts` from the versioned schema.
 * With `--check`, compares instead and exits with status 1 when the file is
 * missing or differs.
 *
 * Usage: node src/tools/generate-types.ts [--check]
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dataDirectory, readSchemaSnapshot } from '../runtime/sync-files.ts';
import { createTranslator, renderContentTypes } from './content-types.ts';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const repositoryRoot = resolve(packageRoot, '..', '..');
const syncRoot = join(packageRoot, 'sync');
const target = join(repositoryRoot, 'packages', 'shared', 'src', 'generated', 'content.ts');

interface TranslationRecord {
	key: string;
	language: string;
	value: string;
}

async function readTranslations(): Promise<TranslationRecord[]> {
	const directory = dataDirectory(syncRoot);
	const metadata = JSON.parse(await readFile(join(directory, 'metadata.json'), 'utf8')) as {
		files: string[];
	};
	const file = metadata.files.find((name) => name.startsWith('directus-translations_'));
	if (file === undefined) {
		return [];
	}
	const content = JSON.parse(await readFile(join(directory, file), 'utf8')) as {
		records: TranslationRecord[];
	};
	return content.records;
}

async function main(): Promise<number> {
	const check = process.argv.includes('--check');
	const snapshot = await readSchemaSnapshot(syncRoot);
	const rendered = renderContentTypes({
		snapshot,
		translate: createTranslator(await readTranslations()),
		source: relative(repositoryRoot, join(syncRoot, 'directus', 'default', 'schema')),
		command: 'pnpm types:generate',
	});
	const displayPath = relative(repositoryRoot, target);
	if (check) {
		const current = await readFile(target, 'utf8').catch(() => null);
		if (current !== rendered) {
			process.stderr.write(
				`${displayPath} is out of date with the versioned schema. Run pnpm types:generate and commit the result.\n`,
			);
			return 1;
		}
		process.stdout.write(`${displayPath} matches the versioned schema.\n`);
		return 0;
	}
	await mkdir(dirname(target), { recursive: true });
	await writeFile(target, rendered);
	process.stdout.write(`Wrote ${displayPath}.\n`);
	return 0;
}

process.exitCode = await main();
