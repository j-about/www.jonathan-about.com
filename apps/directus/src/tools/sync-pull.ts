/**
 * Pulls the schema and configuration of the local Directus into
 * `apps/directus/sync` with `d6s sync pull`, then brings the files into their
 * committed form (see `normalisePulledFiles`).
 *
 * Usage, with the local stack running:
 *   DIRECTUS_LOCAL_TOKEN=<administrator token> pnpm sync:pull
 *
 * The `local` profile of `sync/directus.config.json` points at
 * http://127.0.0.1:8055, where the committed files were pulled from, so the
 * local stack must publish Directus on port 8055 (see `pull-preflight.ts`).
 * The stack's environment file is the repository's `.env`, or the file that
 * `STACK_ENV_FILE` names, as for `scripts/stack.sh`.
 */

import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalisePulledFiles, readDataCollections } from '../runtime/sync-files.ts';
import { LOCAL_PROFILE, localProfileUrl, localStackProblem } from './pull-preflight.ts';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const repositoryRoot = resolve(packageRoot, '..', '..');
const syncRoot = join(packageRoot, 'sync');
const configPath = join(syncRoot, 'directus.config.json');
const environmentPath = process.env.STACK_ENV_FILE ?? join(repositoryRoot, '.env');

const require = createRequire(import.meta.url);
const cli = join(dirname(require.resolve('@directus/cli/package.json')), 'dist', 'bin.js');

async function readOptional(path: string): Promise<string | null> {
	try {
		return await readFile(path, 'utf8');
	} catch (error) {
		if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
			return null;
		}
		throw error;
	}
}

function fail(message: string): void {
	process.stderr.write(`sync:pull: ${message}\n`);
	process.exitCode = 1;
}

async function pull(): Promise<void> {
	const profileUrl = localProfileUrl(JSON.parse(await readFile(configPath, 'utf8')) as unknown);
	if (profileUrl === null) {
		fail(`${configPath} has no "${LOCAL_PROFILE}" profile with a URL.`);
		return;
	}
	const problem = await localStackProblem(
		profileUrl,
		{ environmentPath, environmentFile: await readOptional(environmentPath) },
		fetch,
	);
	if (problem !== null) {
		fail(problem);
		return;
	}
	const committed = await readDataCollections(syncRoot);
	const result = spawnSync(
		process.execPath,
		[cli, '--config', configPath, 'sync', 'pull', '--from', LOCAL_PROFILE, '--no-dashboards'],
		{ cwd: syncRoot, stdio: 'inherit' },
	);
	if (result.status !== 0) {
		process.exitCode = result.status ?? 1;
		return;
	}
	const { removedFiles } = await normalisePulledFiles(syncRoot, committed);
	for (const file of removedFiles) {
		process.stdout.write(`Removed ${file} from the versioned configuration.\n`);
	}
}

await pull();
