/**
 * Pulls the schema and configuration of a running Directus into
 * `apps/directus/sync` with `d6s sync pull`, then brings the files into their
 * committed form (see `normalisePulledFiles`).
 *
 * Usage, with the local stack running:
 *   DIRECTUS_LOCAL_TOKEN=<administrator token> pnpm sync:pull
 *
 * The `local` profile of `sync/directus.config.json` points at
 * http://127.0.0.1:8055, the port the local stack publishes.
 */

import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalisePulledFiles } from '../runtime/sync-files.ts';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const syncRoot = join(packageRoot, 'sync');

const require = createRequire(import.meta.url);
const cli = join(dirname(require.resolve('@directus/cli/package.json')), 'dist', 'bin.js');

const result = spawnSync(
	process.execPath,
	[
		cli,
		'--config',
		join(syncRoot, 'directus.config.json'),
		'sync',
		'pull',
		'--from',
		'local',
		'--no-dashboards',
	],
	{ cwd: syncRoot, stdio: 'inherit' },
);
if (result.status !== 0) {
	process.exitCode = result.status ?? 1;
} else {
	const { removedFiles } = await normalisePulledFiles(syncRoot);
	for (const file of removedFiles) {
		process.stdout.write(`Removed ${file} from the versioned configuration.\n`);
	}
}
