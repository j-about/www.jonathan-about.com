/**
 * Direct PostgreSQL access of the startup runtime.
 *
 * One client holds a session-level advisory lock for the whole startup, so
 * that two containers starting at once (a start-first release) bootstrap,
 * configure and seed one after the other. The lock belongs to the database
 * session: PostgreSQL releases it when the client disconnects, including when
 * the container dies.
 *
 * The runtime also keeps its own bookkeeping in the `jonathan_about` schema.
 * Directus only introspects the `public` schema, so these tables never appear
 * in the Studio and never count as collections.
 */

import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import type { DatabaseSettings } from './environment.ts';
import { StartupLockTimeoutError } from './errors.ts';
import type { Logger } from './log.ts';

export type DatabaseClient = pg.Client;

/** Key of the advisory lock shared by every container of this project. */
export const STARTUP_LOCK_KEY = '4704524965071880193';

/**
 * Longest wait for the startup lock held by another container. With the server
 * start timeout, it stays within the health check start period of the image.
 */
export const STARTUP_LOCK_TIMEOUT_MS = 2 * 60 * 1000;

export const RUNTIME_SCHEMA = 'jonathan_about';

const CONNECT_ATTEMPTS = 30;
const CONNECT_RETRY_DELAY_MS = 2000;

/** Connects to PostgreSQL, retrying while the database is starting. */
export async function connectDatabase(
	settings: DatabaseSettings,
	logger: Logger,
): Promise<DatabaseClient> {
	let lastError: unknown;
	for (let attempt = 1; attempt <= CONNECT_ATTEMPTS; attempt += 1) {
		const client = new pg.Client({
			host: settings.host,
			port: settings.port,
			database: settings.database,
			user: settings.user,
			password: settings.password,
			application_name: 'jonathan-about-startup',
			connectionTimeoutMillis: 10_000,
			keepAlive: true,
		});
		client.on('error', (error) => {
			logger.error('Database connection lost', {
				err: { type: error.name, message: error.message },
			});
		});
		try {
			await client.connect();
			return client;
		} catch (error) {
			lastError = error;
			await client.end().catch(() => undefined);
			logger.warn('Database not reachable yet', {
				attempt,
				attempts: CONNECT_ATTEMPTS,
				err: { type: error instanceof Error ? error.name : typeof error },
			});
			if (attempt < CONNECT_ATTEMPTS) {
				await delay(CONNECT_RETRY_DELAY_MS);
			}
		}
	}
	throw new Error('Could not connect to the database', { cause: lastError });
}

/** Pause between two attempts to take the startup lock. */
export const STARTUP_LOCK_POLL_INTERVAL_MS = 1000;

/**
 * Waits for the startup lock. Fails after `timeoutMs` rather than waiting
 * forever behind a container that is stuck.
 *
 * The lock is polled with `pg_try_advisory_lock` instead of waiting inside
 * `pg_advisory_lock`: a statement blocked on the lock keeps a transaction
 * open, and the Directus migrations that build indexes with
 * `CREATE INDEX CONCURRENTLY` wait for every open transaction, so the
 * container holding the lock would never finish its bootstrap. Between two
 * attempts this connection holds no transaction.
 */
export async function acquireStartupLock(
	client: DatabaseClient,
	timeoutMs: number = STARTUP_LOCK_TIMEOUT_MS,
	pollIntervalMs: number = STARTUP_LOCK_POLL_INTERVAL_MS,
): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	for (;;) {
		const result = await client.query<{ acquired: boolean }>(
			'SELECT pg_try_advisory_lock($1::bigint) AS acquired',
			[STARTUP_LOCK_KEY],
		);
		if (result.rows[0]?.acquired === true) {
			return;
		}
		if (Date.now() >= deadline) {
			throw new StartupLockTimeoutError(
				`Another Directus container kept the startup lock for more than ${String(timeoutMs)} ms`,
			);
		}
		await delay(pollIntervalMs);
	}
}

export async function releaseStartupLock(client: DatabaseClient): Promise<void> {
	await client.query('SELECT pg_advisory_unlock($1::bigint)', [STARTUP_LOCK_KEY]);
}

/** Creates the runtime's bookkeeping schema and tables when they are missing. */
export async function ensureRuntimeSchema(client: DatabaseClient): Promise<void> {
	await client.query(`CREATE SCHEMA IF NOT EXISTS ${RUNTIME_SCHEMA}`);
	await client.query(
		`CREATE TABLE IF NOT EXISTS ${RUNTIME_SCHEMA}.seed_markers (
			name text PRIMARY KEY,
			seeded_at timestamptz NOT NULL DEFAULT now()
		)`,
	);
}

export async function hasSeedMarker(client: DatabaseClient, name: string): Promise<boolean> {
	const result = await client.query<{ present: boolean }>(
		`SELECT EXISTS (SELECT 1 FROM ${RUNTIME_SCHEMA}.seed_markers WHERE name = $1) AS present`,
		[name],
	);
	return result.rows[0]?.present === true;
}

export async function writeSeedMarker(client: DatabaseClient, name: string): Promise<void> {
	await client.query(
		`INSERT INTO ${RUNTIME_SCHEMA}.seed_markers (name) VALUES ($1) ON CONFLICT (name) DO NOTHING`,
		[name],
	);
}

/**
 * Primary key of the Directus user with this e-mail address, compared without
 * case as Directus compares them, or `null` when there is none. The address
 * travels as a query parameter of this connection only.
 */
export async function findUserIdByEmail(
	client: DatabaseClient,
	email: string,
): Promise<string | null> {
	const result = await client.query<{ id: string }>(
		'SELECT id FROM public.directus_users WHERE lower(email) = lower($1) LIMIT 1',
		[email],
	);
	return result.rows[0]?.id ?? null;
}

/** Quotes a PostgreSQL identifier that has already been checked against the content model. */
function quoteIdentifier(identifier: string): string {
	if (!/^[a-z_][a-z0-9_]*$/.test(identifier)) {
		throw new Error(`Unexpected identifier ${identifier}`);
	}
	return `"${identifier}"`;
}

/** Whether a content table holds at least one row. */
export async function tableHasRows(client: DatabaseClient, table: string): Promise<boolean> {
	const result = await client.query<{ present: boolean }>(
		`SELECT EXISTS (SELECT 1 FROM public.${quoteIdentifier(table)}) AS present`,
	);
	return result.rows[0]?.present === true;
}
