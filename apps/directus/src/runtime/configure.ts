/**
 * Applies the versioned configuration with Directus Environment Sync.
 *
 * 1. The schema snapshot is assembled from the committed files and compared
 *    with the live schema through `POST /schema/diff?mode=mirror`.
 * 2. Changes that would drop or destructively alter data stop the startup,
 *    unless `DIRECTUS_ALLOW_DESTRUCTIVE_SCHEMA=true`; each of them is logged.
 * 3. `d6s sync push --mode mirror` applies the schema and the configuration
 *    records (policies, permissions, flows, presets, settings, translations),
 *    so that the live configuration matches the repository exactly.
 * 4. Directus reloads its flows from the committed configuration.
 * 5. The settings that depend on the environment (Preview Base URL, Visual
 *    Editor URL) are set.
 */

import { spawn } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import {
	customEndpoint,
	type DirectusClient,
	type RestClient,
	schemaDiff,
	updateSettings,
} from '@directus/sdk';
import type { ContentSchema } from '@jonathan-about/shared';
import type { RuntimeEnvironment } from './environment.ts';
import { CommandFailedError, DestructiveSchemaChangeError } from './errors.ts';
import type { Logger } from './log.ts';
import {
	EMPTY_SCHEMA_DIFF,
	findDestructiveChanges,
	parseSchemaDiff,
	type SchemaDiff,
	summariseSchemaDiff,
} from './schema-guard.ts';
import {
	prepareWorkingCopy,
	RUNTIME_PROFILE,
	RUNTIME_TOKEN_VARIABLE,
	readSchemaSnapshot,
} from './sync-files.ts';

/** REST client authenticated with the service account's token. */
export type AdminClient = DirectusClient<ContentSchema> & RestClient<ContentSchema>;

/** Path of the `d6s` command-line entry point of `@directus/cli`. */
function resolveSyncCli(): string {
	const require = createRequire(import.meta.url);
	return join(dirname(require.resolve('@directus/cli/package.json')), 'dist', 'bin.js');
}

/** Builds the Preview Base URL: the website's preview entry point, which carries the preview token. */
export function previewBaseUrl(environment: RuntimeEnvironment): string {
	return `${environment.previewBaseUrl}/api/preview/${environment.previewToken}`;
}

/**
 * URLs the Visual Editor module opens: the home page through the preview
 * entry point, which puts the framed website in preview mode.
 */
export function visualEditorUrls(environment: RuntimeEnvironment): { url: string }[] {
	return [{ url: `${previewBaseUrl(environment)}/` }];
}

interface PushResult {
	readonly stdout: string;
}

function runSyncPush(workingDirectory: string, token: string, logger: Logger): Promise<PushResult> {
	const args = [
		resolveSyncCli(),
		'--json',
		'--no-color',
		'--no-interactive',
		'--config',
		join(workingDirectory, 'directus.config.json'),
		'sync',
		'push',
		'--to',
		RUNTIME_PROFILE,
		'--mode',
		'mirror',
		'--dangerously-allow-delete',
		'--yes',
	];
	return new Promise((resolve, reject) => {
		const child = spawn(process.execPath, args, {
			cwd: workingDirectory,
			env: {
				PATH: process.env.PATH ?? '',
				HOME: workingDirectory,
				NO_INTERACTIVE: '1',
				NO_COLOR: '1',
				[RUNTIME_TOKEN_VARIABLE]: token,
			},
			stdio: ['ignore', 'pipe', 'pipe'],
		});
		const stdout: Buffer[] = [];
		child.stdout.on('data', (chunk: Buffer) => stdout.push(chunk));
		child.stderr.on('data', (chunk: Buffer) => {
			for (const line of chunk.toString('utf8').split('\n')) {
				if (line.trim() !== '') {
					logger.info('d6s', { output: line.trim() });
				}
			}
		});
		child.on('error', reject);
		child.on('close', (code, signal) => {
			const output = Buffer.concat(stdout).toString('utf8');
			if (code === 0) {
				resolve({ stdout: output });
				return;
			}
			for (const line of output.split('\n')) {
				if (line.trim() !== '') {
					logger.error('d6s', { output: line.trim() });
				}
			}
			reject(new CommandFailedError('d6s sync push', code, signal));
		});
	});
}

/** Parses `d6s --json` output, which is one JSON document, for the log. */
function parsePushReport(stdout: string): unknown {
	const text = stdout.trim();
	if (text === '') {
		return null;
	}
	try {
		return JSON.parse(text) as unknown;
	} catch {
		return { raw: text };
	}
}

/**
 * Makes the running Directus reload its flows from the database.
 *
 * Directus reloads its flows whenever flows are updated. The batch import of
 * `d6s sync push` writes flows and operations inside one transaction, so the
 * reloads it triggers read the flows as they were before that transaction
 * committed. Once the push has returned, an update of no flow, which writes
 * nothing, triggers a reload that reads the committed flows.
 */
async function reloadFlows(client: AdminClient): Promise<void> {
	await client.request(
		customEndpoint<unknown>({
			path: '/flows',
			method: 'PATCH',
			body: JSON.stringify({ keys: [], data: {} }),
		}),
	);
}

async function fetchSchemaDiff(client: AdminClient, syncRoot: string): Promise<SchemaDiff> {
	const snapshot = await readSchemaSnapshot(syncRoot);
	const response: unknown = await client.request(schemaDiff(snapshot, { mode: 'mirror' }));
	if (response === null || response === undefined || response === '') {
		return EMPTY_SCHEMA_DIFF;
	}
	const diff =
		typeof response === 'object' && 'diff' in response
			? (response as { diff: unknown }).diff
			: undefined;
	return parseSchemaDiff(diff);
}

export interface ConfigureOptions {
	readonly client: AdminClient;
	readonly token: string;
	readonly directusUrl: string;
	readonly syncRoot: string;
	readonly environment: RuntimeEnvironment;
	readonly logger: Logger;
}

export async function applyConfiguration(options: ConfigureOptions): Promise<void> {
	const { client, token, directusUrl, syncRoot, environment, logger } = options;

	const diff = await fetchSchemaDiff(client, syncRoot);
	const changes = summariseSchemaDiff(diff);
	const destructive = findDestructiveChanges(diff);
	logger.info('Schema compared with the versioned snapshot', {
		changes: changes.length,
		destructive: destructive.length,
	});

	if (destructive.length > 0) {
		for (const change of destructive) {
			logger.warn('Destructive schema change', { change });
		}
		if (!environment.allowDestructiveSchema) {
			throw new DestructiveSchemaChangeError(destructive);
		}
		logger.warn('DIRECTUS_ALLOW_DESTRUCTIVE_SCHEMA=true: applying the destructive changes above');
	}

	const workingDirectory = await prepareWorkingCopy(syncRoot, directusUrl);
	try {
		const { stdout } = await runSyncPush(workingDirectory, token, logger);
		for (const change of changes) {
			logger.info('Schema change applied', { change });
		}
		logger.info('Versioned configuration applied', { report: parsePushReport(stdout) });
	} finally {
		await rm(workingDirectory, { recursive: true, force: true });
	}

	await reloadFlows(client);
	logger.info('Flows reloaded');

	await client.request(
		updateSettings({
			preview_base_url: previewBaseUrl(environment),
			visual_editor_urls: visualEditorUrls(environment),
		}),
	);
	logger.info('Environment settings injected', {
		settings: ['preview_base_url', 'visual_editor_urls'],
	});
}
