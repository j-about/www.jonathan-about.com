/**
 * Runs the Directus processes of the official image the way its own
 * `docker-entrypoint.cjs` does: `cli.js bootstrap` (installation, migrations
 * and, on an empty database, the first administrator), then `pm2-runtime`
 * as the long-lived supervisor of `cli.js start`.
 */

import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { CommandFailedError, DirectusUnavailableError } from './errors.ts';
import type { Logger } from './log.ts';

/** Installation directory of Directus in the official image. */
export const DIRECTUS_ROOT = '/directus';

/** Runs `directus bootstrap` and waits for it to finish. */
export function runBootstrap(): void {
	const result = spawnSync(process.execPath, ['cli.js', 'bootstrap'], {
		cwd: DIRECTUS_ROOT,
		stdio: 'inherit',
	});
	if (result.error !== undefined) {
		throw result.error;
	}
	if (result.status !== 0) {
		throw new CommandFailedError('directus bootstrap', result.status, result.signal);
	}
}

/** Resolves `pm2-runtime` from the dependencies of `@directus/api`, as the image's entrypoint does. */
function resolvePm2Runtime(): string {
	const apiManifest = realpathSync(
		join(DIRECTUS_ROOT, 'node_modules', '@directus', 'api', 'package.json'),
	);
	return createRequire(apiManifest).resolve('pm2/bin/pm2-runtime');
}

/** Starts the Directus server under `pm2-runtime`. */
export function startServer(): ChildProcess {
	return spawn(process.execPath, [resolvePm2Runtime(), 'start', 'ecosystem.config.cjs'], {
		cwd: DIRECTUS_ROOT,
		stdio: 'inherit',
	});
}

const PING_INTERVAL_MS = 500;
const PING_REQUEST_TIMEOUT_MS = 2000;

/**
 * Polls `GET /server/ping` until Directus answers `pong`. Fails when the
 * server process stops first or when `timeoutMs` elapses.
 */
export async function waitForServer(
	baseUrl: string,
	server: ChildProcess,
	timeoutMs: number,
	logger: Logger,
): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	let attempts = 0;
	while (Date.now() < deadline) {
		if (server.exitCode !== null || server.signalCode !== null) {
			throw new DirectusUnavailableError('The Directus server stopped before answering');
		}
		attempts += 1;
		try {
			const response = await fetch(`${baseUrl}/server/ping`, {
				signal: AbortSignal.timeout(PING_REQUEST_TIMEOUT_MS),
			});
			if (response.ok && (await response.text()) === 'pong') {
				logger.info('Directus answers on /server/ping', { attempts });
				return;
			}
		} catch {
			// The server is not listening yet; the next attempt follows the delay below.
		}
		await delay(PING_INTERVAL_MS);
	}
	throw new DirectusUnavailableError(
		`Directus did not answer on /server/ping within ${String(timeoutMs)} ms`,
	);
}
