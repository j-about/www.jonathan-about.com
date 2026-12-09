/**
 * Relays the output of the Directus processes to the container's standard
 * output, one JSON object per line.
 *
 * Directus itself logs JSON (`LOG_STYLE=raw`): those lines pass through
 * unchanged. Everything else becomes a record of the startup logger's format:
 * the plain-text messages of `pm2-runtime` (`<date>: PM2 <method>: <text>`,
 * at the level of the console method PM2 used) and any other line, such as a
 * Node.js warning (`info` from standard output, `warn` from standard error).
 */

import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';
import { createLogger, type LineWriter, type Logger } from './log.ts';

export type OutputStream = 'stdout' | 'stderr';

/** The standard streams of a child process started with `stdio: ['ignore', 'pipe', 'pipe']`. */
export interface PipedOutput {
	readonly stdout: Readable;
	readonly stderr: Readable;
}

/** A message `pm2-runtime` prints through its console: `2026-01-01T00:00:00: PM2 log: text`. */
const PM2_MESSAGE = /^\S+: PM2 (log|info|warn|error): (.*)$/;

type Pm2Method = 'log' | 'info' | 'warn' | 'error';

function isPm2Method(value: string | undefined): value is Pm2Method {
	return value === 'log' || value === 'info' || value === 'warn' || value === 'error';
}

/** Whether a line is a whole JSON object, as Directus writes its records. */
export function isJsonObjectLine(line: string): boolean {
	if (!line.startsWith('{')) {
		return false;
	}
	try {
		const value: unknown = JSON.parse(line);
		return typeof value === 'object' && value !== null && !Array.isArray(value);
	} catch {
		return false;
	}
}

export interface LineRelay {
	/** Relays one line of `stream`, without its line terminator. */
	relay(line: string, stream: OutputStream): void;
}

/**
 * Creates a relay that writes JSON object lines as they are and logs every
 * other non-blank line with `component` (`pm2` for the messages of PM2).
 */
export function createLineRelay(
	component: string,
	write: LineWriter,
	now: () => number = Date.now,
): LineRelay {
	const processLogger = createLogger({ component }, write, now);
	const pm2Logger = createLogger({ component: 'pm2' }, write, now);

	const logPm2 = (logger: Logger, method: Pm2Method, message: string): void => {
		if (method === 'error') {
			logger.error(message);
		} else if (method === 'warn') {
			logger.warn(message);
		} else {
			logger.info(message);
		}
	};

	return {
		relay(line, stream) {
			const text = line.trimEnd();
			if (text === '') {
				return;
			}
			if (isJsonObjectLine(text)) {
				write(`${text}\n`);
				return;
			}
			const pm2 = PM2_MESSAGE.exec(text);
			const method = pm2?.[1];
			if (pm2 !== null && isPm2Method(method)) {
				logPm2(pm2Logger.child({ stream }), method, pm2[2] ?? '');
				return;
			}
			if (stream === 'stderr') {
				processLogger.warn(text, { stream });
			} else {
				processLogger.info(text, { stream });
			}
		},
	};
}

function relayStream(input: Readable, stream: OutputStream, relay: LineRelay): Promise<void> {
	return new Promise((resolve) => {
		const lines = createInterface({ input, crlfDelay: Number.POSITIVE_INFINITY });
		lines.on('line', (line) => relay.relay(line, stream));
		lines.on('close', resolve);
		input.once('close', resolve);
	});
}

/**
 * Relays both output streams of a child process line by line. The returned
 * promise settles once both streams have ended and their last line is written.
 */
export function relayOutput(output: PipedOutput, relay: LineRelay): Promise<void> {
	return Promise.all([
		relayStream(output.stdout, 'stdout', relay),
		relayStream(output.stderr, 'stderr', relay),
	]).then(() => undefined);
}
