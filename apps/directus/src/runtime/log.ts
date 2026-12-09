/**
 * Structured logger for the startup runtime.
 *
 * Each record is one JSON object per line on standard output, with the same
 * `level`, `time` and `msg` keys as the Directus server logs (`LOG_STYLE=raw`),
 * so that both streams can be parsed by the same log pipeline. Callers pass
 * only non-sensitive fields: tokens, passwords and personal data never reach
 * this module.
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export type LogFields = Readonly<Record<string, unknown>>;

export interface Logger {
	debug(message: string, fields?: LogFields): void;
	info(message: string, fields?: LogFields): void;
	warn(message: string, fields?: LogFields): void;
	error(message: string, fields?: LogFields): void;
	/** Returns a logger that adds `fields` to every record. */
	child(fields: LogFields): Logger;
}

/** Numeric levels used by pino, which Directus logs with. */
const LEVEL_VALUES: Readonly<Record<LogLevel, number>> = {
	debug: 20,
	info: 30,
	warn: 40,
	error: 50,
};

export type LineWriter = (line: string) => void;

/** Writes to the process's standard output. */
export const writeToStdout: LineWriter = (line) => {
	process.stdout.write(line);
};

/** Converts an error into plain, serialisable fields. */
export function errorFields(error: unknown): LogFields {
	if (error instanceof Error) {
		const fields: Record<string, unknown> = {
			type: error.name,
			message: error.message,
		};
		if (error.stack !== undefined) {
			fields.stack = error.stack;
		}
		if (error.cause !== undefined) {
			fields.cause = errorFields(error.cause);
		}
		return fields;
	}
	return { type: typeof error, message: String(error) };
}

export function createLogger(
	baseFields: LogFields = {},
	write: LineWriter = writeToStdout,
	now: () => number = Date.now,
): Logger {
	const emit = (level: LogLevel, message: string, fields: LogFields | undefined): void => {
		const record = {
			level: LEVEL_VALUES[level],
			time: now(),
			...baseFields,
			...fields,
			msg: message,
		};
		write(`${JSON.stringify(record)}\n`);
	};
	return {
		debug: (message, fields) => emit('debug', message, fields),
		info: (message, fields) => emit('info', message, fields),
		warn: (message, fields) => emit('warn', message, fields),
		error: (message, fields) => emit('error', message, fields),
		child: (fields) => createLogger({ ...baseFields, ...fields }, write, now),
	};
}
