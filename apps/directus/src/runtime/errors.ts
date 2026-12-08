/**
 * Typed errors of the startup runtime. Any of them stops the container with a
 * non-zero exit status, so that Docker Swarm rolls the release back.
 */

import type { SchemaChange } from './schema-guard.ts';

export class StartupError extends Error {
	override readonly name: string = 'StartupError';
}

/** An environment variable is missing or malformed. */
export class ConfigurationError extends StartupError {
	override readonly name: string = 'ConfigurationError';
	readonly variables: readonly string[];

	constructor(message: string, variables: readonly string[]) {
		super(message);
		this.variables = variables;
	}
}

/** A child process (Directus bootstrap, Environment Sync) exited unsuccessfully. */
export class CommandFailedError extends StartupError {
	override readonly name: string = 'CommandFailedError';
	readonly command: string;
	readonly exitCode: number | null;
	readonly signal: string | null;

	constructor(command: string, exitCode: number | null, signal: string | null) {
		super(
			`${command} exited with ${signal === null ? `status ${String(exitCode)}` : `signal ${signal}`}`,
		);
		this.command = command;
		this.exitCode = exitCode;
		this.signal = signal;
	}
}

/** Directus did not answer on `/server/ping` in time, or its process stopped. */
export class DirectusUnavailableError extends StartupError {
	override readonly name: string = 'DirectusUnavailableError';
}

/** Another container held the startup lock for longer than the allowed wait. */
export class StartupLockTimeoutError extends StartupError {
	override readonly name: string = 'StartupLockTimeoutError';
}

/** The versioned schema would drop or destructively alter data. */
export class DestructiveSchemaChangeError extends StartupError {
	override readonly name: string = 'DestructiveSchemaChangeError';
	readonly changes: readonly SchemaChange[];

	constructor(changes: readonly SchemaChange[]) {
		super(
			`The versioned schema contains ${String(changes.length)} destructive change(s); set DIRECTUS_ALLOW_DESTRUCTIVE_SCHEMA=true for this deployment to apply them`,
		);
		this.changes = changes;
	}
}

/** The versioned configuration or the seed files are malformed. */
export class InvalidSyncFilesError extends StartupError {
	override readonly name: string = 'InvalidSyncFilesError';
}
