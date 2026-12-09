/**
 * Runs the Directus processes of the official image the way its own
 * `docker-entrypoint.cjs` does: `cli.js bootstrap` (installation, migrations
 * and, on an empty database, the first administrator), then `pm2-runtime`
 * as the long-lived supervisor of `cli.js start`.
 *
 * Both run with piped output, relayed line by line to standard output as JSON
 * records (see `process-output.ts`).
 */

import { type ChildProcessByStdio, spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { constants } from 'node:os';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { CommandFailedError, DirectusUnavailableError } from './errors.ts';
import { type Logger, writeToStdout } from './log.ts';
import { createLineRelay, relayOutput } from './process-output.ts';

/** Installation directory of Directus in the official image. */
export const DIRECTUS_ROOT = '/directus';

/** A Directus process with its output relayed to standard output. */
export interface DirectusProcess {
	readonly child: ChildProcessByStdio<null, Readable, Readable>;
	/** Settles once the process's output streams have ended and been relayed. */
	readonly outputRelayed: Promise<void>;
}

function startDirectusProcess(component: string, args: readonly string[]): DirectusProcess {
	const child = spawn(process.execPath, args, {
		cwd: DIRECTUS_ROOT,
		stdio: ['ignore', 'pipe', 'pipe'],
	});
	const outputRelayed = relayOutput(child, createLineRelay(component, writeToStdout));
	return { child, outputRelayed };
}

/** Runs `directus bootstrap` and waits for it to finish. */
export async function runBootstrap(): Promise<void> {
	const { child, outputRelayed } = startDirectusProcess('bootstrap', ['cli.js', 'bootstrap']);
	const [code, signal] = await new Promise<[number | null, NodeJS.Signals | null]>(
		(resolve, reject) => {
			child.on('error', reject);
			child.on('close', (exitCode, exitSignal) => resolve([exitCode, exitSignal]));
		},
	);
	await outputRelayed;
	if (code !== 0) {
		throw new CommandFailedError('directus bootstrap', code, signal);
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
export function startServer(): DirectusProcess {
	return startDirectusProcess('server', [resolvePm2Runtime(), 'start', 'ecosystem.config.cjs']);
}

/**
 * Exit status that reports how a process ended: its own status, or 128 plus
 * the number of the signal that ended it, as shells report it. The container's
 * main process runs as PID 1, which a signal sent to itself does not end.
 */
export function exitStatus(code: number | null, signal: NodeJS.Signals | null): number {
	if (signal !== null) {
		return 128 + constants.signals[signal];
	}
	return code ?? 0;
}

const PING_INTERVAL_MS = 500;
const PING_REQUEST_TIMEOUT_MS = 2000;

/**
 * Polls `GET /server/ping` until Directus answers `pong`. Fails when the
 * server process stops first or when `timeoutMs` elapses.
 */
export async function waitForServer(
	baseUrl: string,
	server: DirectusProcess,
	timeoutMs: number,
	logger: Logger,
): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	let attempts = 0;
	while (Date.now() < deadline) {
		if (server.child.exitCode !== null || server.child.signalCode !== null) {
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
