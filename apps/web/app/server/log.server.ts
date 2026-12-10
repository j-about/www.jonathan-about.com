/**
 * Structured logger of the website server.
 *
 * Each record is one JSON object per line on standard output, with the same
 * keys as the Directus logs (`level` as a pino number, `time` in milliseconds
 * since the epoch, `msg`) and `component: "web"`, so that both services can
 * be parsed by one log pipeline. Callers pass only non-sensitive fields:
 * tokens, cookies, IP addresses, user agents, query strings and content
 * values never reach a record. Paths are logged through `loggablePath`,
 * which takes the tokens of the environment only to remove them.
 */

import { PREVIEW_PREFIX_SEGMENTS } from './preview-route.server.ts';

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
 * Stands for a secret, or for everything after the prefix of the preview
 * entry point, in a logged path.
 */
const REDACTED = '[token]';

/** One character of a path, or one percent-encoded byte (`%2F`) with its hexadecimal digits. */
const PATH_UNIT = /%([0-9a-f]{2})|[\s\S]/giu;

interface PathSegment {
	/** The segment percent-decoded byte by byte, in lowercase. */
	readonly key: string;
	/** Offset in the path of the first character of the segment. */
	readonly start: number;
	/** Offset in the path just after the segment. */
	readonly end: number;
}

/**
 * Segments of `path`, separated by `/` or `\\`, written plainly or
 * percent-encoded (`%2F`, `%5C`): every separator that the URL parser, the
 * router or a decoder of the path recognises.
 */
function pathSegments(path: string): PathSegment[] {
	const segments: PathSegment[] = [];
	let key = '';
	let start = 0;
	for (const unit of path.matchAll(PATH_UNIT)) {
		const hex = unit[1];
		const character = hex === undefined ? unit[0] : String.fromCharCode(Number.parseInt(hex, 16));
		if (character === '/' || character === '\\') {
			segments.push({ key: key.toLowerCase(), start, end: unit.index });
			key = '';
			start = unit.index + unit[0].length;
		} else {
			key += character;
		}
	}
	segments.push({ key: key.toLowerCase(), start, end: path.length });
	return segments;
}

/**
 * Offset in the path just after the prefix of the preview entry point: the
 * first segment `api`, then the first segment `preview` after it; `null`
 * when the path has no such segments.
 */
function previewPrefixEnd(segments: readonly PathSegment[]): number | null {
	let matched = 0;
	for (const segment of segments) {
		if (segment.key === PREVIEW_PREFIX_SEGMENTS[matched]) {
			matched += 1;
			if (matched === PREVIEW_PREFIX_SEGMENTS.length) {
				return segment.end;
			}
		}
	}
	return null;
}

/** `pathname` with `[token]` in place of each of `segments` that holds one of `secrets`. */
function withoutSecrets(
	pathname: string,
	segments: readonly PathSegment[],
	secrets: readonly string[],
): string {
	let logged = '';
	let offset = 0;
	for (const segment of segments) {
		const holdsSecret = secrets.some((secret) => segment.key.includes(secret));
		logged += pathname.slice(offset, segment.start);
		logged += holdsSecret ? REDACTED : pathname.slice(segment.start, segment.end);
		offset = segment.end;
	}
	return logged + pathname.slice(offset);
}

/**
 * Path of a request as it may be logged: the query string is dropped, every
 * segment that holds one of `secrets` (the tokens of the environment) is
 * replaced with `[token]`, and in a path that contains the prefix of the
 * preview entry point, everything after the prefix is replaced with
 * `[token]`, so that a wrong token is not written either.
 *
 * Segments are compared percent-decoded and in any letter case, with plain
 * and percent-encoded slashes and backslashes as separators: a secret is
 * found however the path spells it, and the prefix in every form that the
 * URL parser, the router or a decoder of the path could read as
 * `/api/preview/<token>`. Its two segments need not be adjacent, since dot
 * segments between them (`/api/x/../preview`) resolve away. So
 * `/_data/api/preview/<token>/x` is logged as `/_data/api/preview/[token]`,
 * `/API/%70review/<token>` as `/API/%70review/[token]`, and
 * `/<token>/../api/preview/<token>/x` as `/[token]/../api/preview/[token]`.
 */
export function loggablePath(path: string, secrets: readonly string[]): string {
	const queryStart = path.search(/[?#]/u);
	const pathname = queryStart === -1 ? path : path.slice(0, queryStart);
	const keys = secrets.filter((secret) => secret !== '').map((secret) => secret.toLowerCase());
	const segments = pathSegments(pathname);
	const prefixEnd = previewPrefixEnd(segments);
	if (prefixEnd === null || !/[^/\\]/u.test(pathname.slice(prefixEnd))) {
		return withoutSecrets(pathname, segments, keys);
	}
	const head = segments.filter((segment) => segment.end <= prefixEnd);
	return `${withoutSecrets(pathname.slice(0, prefixEnd), head, keys)}/${REDACTED}`;
}
