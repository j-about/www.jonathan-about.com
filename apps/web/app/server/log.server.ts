/**
 * Structured logger of the website server.
 *
 * Each record is one JSON object per line on standard output, with the same
 * keys as the Directus logs (`level` as a pino number, `time` in milliseconds
 * since the epoch, `msg`) and `component: "web"`, so that both services can
 * be parsed by one log pipeline. Callers pass only non-sensitive fields:
 * tokens, cookies, IP addresses, user agents, query strings and content
 * values never reach this module.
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

/** Numeric levels of pino, which Directus logs with. */
export const LEVEL_VALUES: Readonly<Record<LogLevel, number>> = {
	debug: 20,
	info: 30,
	warn: 40,
	error: 50,
};

export type LineWriter = (line: string) => void;

const writeToStdout: LineWriter = (line) => {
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

export interface LoggerOptions {
	readonly fields?: LogFields;
	readonly minimumLevel?: LogLevel;
	readonly write?: LineWriter;
	readonly now?: () => number;
}

export function createLogger(options: LoggerOptions = {}): Logger {
	const baseFields = options.fields ?? {};
	const minimum = LEVEL_VALUES[options.minimumLevel ?? 'info'];
	const write = options.write ?? writeToStdout;
	const now = options.now ?? Date.now;

	const emit = (level: LogLevel, message: string, fields: LogFields | undefined): void => {
		const value = LEVEL_VALUES[level];
		if (value < minimum) {
			return;
		}
		const record = {
			level: value,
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
		child: (fields) =>
			createLogger({
				fields: { ...baseFields, ...fields },
				minimumLevel: options.minimumLevel ?? 'info',
				write,
				now,
			}),
	};
}

/**
 * Path of a request as it may be logged: the query string is dropped and the
 * token segment of the preview entry point is replaced.
 */
export function loggablePath(pathname: string): string {
	return pathname.replace(/^\/api\/preview\/[^/]*/, '/api/preview/[token]');
}
