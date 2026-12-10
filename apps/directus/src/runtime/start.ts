/**
 * Entry point of the Directus container.
 *
 * Under a PostgreSQL advisory lock shared by every container of the project:
 *   1. `directus bootstrap` installs or migrates the database;
 *   2. the service account is prepared and the Directus server is started;
 *   3. once Directus answers on `/server/ping`, the versioned configuration is
 *      applied and the content seed imported, with a token that only exists
 *      for this startup, and the service account is suspended again;
 *   4. the ready marker is written; the image's health check requires it.
 * Any failure stops the server and exits with a non-zero status, so that
 * Docker Swarm rolls the release back. Afterwards the process stays in the
 * foreground with the server, forwarding termination signals to it.
 */

import { rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createDirectus, rest, staticToken } from '@directus/sdk';
import type { ContentSchema } from '@jonathan-about/shared';
import { type AdminClient, applyConfiguration } from './configure.ts';
import {
	acquireStartupLock,
	connectDatabase,
	type DatabaseClient,
	ensureRuntimeSchema,
	releaseStartupLock,
} from './database.ts';
import {
	type DirectusProcess,
	exitStatus,
	runBootstrap,
	startServer,
	waitForServer,
} from './directus-process.ts';
import { type RuntimeEnvironment, readRuntimeEnvironment } from './environment.ts';
import { DestructiveSchemaChangeError } from './errors.ts';
import { createLogger, errorFields, type Logger } from './log.ts';
import { seed } from './seed.ts';
import {
	activateServiceAccount,
	ensureServiceAccount,
	suspendServiceAccount,
} from './service-account.ts';

/** File whose presence tells the health check that configuration and seed succeeded. */
export const READY_MARKER = '/tmp/directus-startup-complete';

/** Time the server gets to stop after a failed startup before the process exits anyway. */
const SHUTDOWN_GRACE_MS = 15_000;

/**
 * Longest wait for Directus to answer after `pm2-runtime` starts. With the
 * startup lock timeout, it stays within the health check start period of the image.
 */
const SERVER_START_TIMEOUT_MS = 2 * 60 * 1000;

/**
 * Longest wait, once the server process has exited, for the rest of its output
 * to be relayed; a process it started could otherwise keep the pipes open.
 */
const OUTPUT_DRAIN_TIMEOUT_MS = 5000;

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const syncRoot = join(packageRoot, 'sync');
const seedRoot = join(packageRoot, 'seed');

const TERMINATION_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT'] as const;

function forwardSignals(server: DirectusProcess): void {
	for (const signal of TERMINATION_SIGNALS) {
		process.on(signal, () => {
			server.child.kill(signal);
		});
	}
}

/** Ends this process with the exit status of the server process, once its output is relayed. */
function exitWithServer(server: DirectusProcess): void {
	const exit = (code: number | null, signal: NodeJS.Signals | null): void => {
		void Promise.race([server.outputRelayed, delay(OUTPUT_DRAIN_TIMEOUT_MS)]).then(() => {
			process.exit(exitStatus(code, signal));
		});
	};
	const { child } = server;
	if (child.exitCode !== null || child.signalCode !== null) {
		exit(child.exitCode, child.signalCode);
	} else {
		child.once('exit', exit);
	}
}

async function configureAndSeed(
	database: DatabaseClient,
	logger: Logger,
	directusUrl: string,
	environment: RuntimeEnvironment,
): Promise<void> {
	const token = await activateServiceAccount(database);
	const client: AdminClient = createDirectus<ContentSchema>(directusUrl)
		.with(staticToken(token))
		.with(rest());
	try {
		await applyConfiguration({
			client,
			token,
			directusUrl,
			syncRoot,
			environment,
			logger: logger.child({ step: 'configure' }),
		});
		await seed({
			client,
			database,
			environment,
			seedRoot,
			logger: logger.child({ step: 'seed' }),
		});
	} finally {
		await suspendServiceAccount({ api: client, database, logger });
	}
}

async function main(): Promise<void> {
	const logger = createLogger({ component: 'startup' });
	await rm(READY_MARKER, { force: true });

	let server: DirectusProcess | null = null;
	let database: DatabaseClient | null = null;
	try {
		const environment = readRuntimeEnvironment(process.env);
		const directusUrl = `http://127.0.0.1:${String(environment.directusPort)}`;

		database = await connectDatabase(environment.database, logger);
		logger.info('Waiting for the startup lock');
		await acquireStartupLock(database);
		logger.info('Startup lock acquired');

		await runBootstrap();
		await ensureRuntimeSchema(database);
		await ensureServiceAccount(database);

		const startedServer = startServer();
		server = startedServer;
		forwardSignals(startedServer);
		await waitForServer(directusUrl, startedServer, SERVER_START_TIMEOUT_MS, logger);

		await configureAndSeed(database, logger, directusUrl, environment);

		await releaseStartupLock(database);
		await writeFile(READY_MARKER, `${new Date().toISOString()}\n`);
		logger.info('Directus is configured and seeded');
		exitWithServer(startedServer);
	} catch (error) {
		if (error instanceof DestructiveSchemaChangeError) {
			logger.error('Startup refused: destructive schema changes', {
				changes: error.changes,
				err: errorFields(error),
			});
		} else {
			logger.error('Startup failed', { err: errorFields(error) });
		}
		process.exitCode = 1;
		if (server !== null && server.child.exitCode === null && server.child.signalCode === null) {
			server.child.kill('SIGTERM');
			setTimeout(() => process.exit(1), SHUTDOWN_GRACE_MS).unref();
		}
	} finally {
		await database?.end().catch(() => undefined);
	}
}

await main();
