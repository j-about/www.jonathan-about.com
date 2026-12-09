import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import {
	createLineRelay,
	isJsonObjectLine,
	relayOutput,
} from '../../src/runtime/process-output.ts';

function capture(): { lines: string[]; write: (line: string) => void } {
	const lines: string[] = [];
	return {
		lines,
		write: (line) => {
			expect(line.endsWith('\n')).toBe(true);
			expect(line.slice(0, -1)).not.toContain('\n');
			lines.push(line.slice(0, -1));
		},
	};
}

function records(lines: readonly string[]): unknown[] {
	return lines.map((line) => JSON.parse(line) as unknown);
}

const DIRECTUS_RECORD =
	'{"level":30,"time":1796818708812,"pid":119,"hostname":"585cc3877df3","msg":"Extensions loaded"}';

describe('isJsonObjectLine', () => {
	it('accepts a JSON object only', () => {
		expect(isJsonObjectLine(DIRECTUS_RECORD)).toBe(true);
		expect(isJsonObjectLine('{}')).toBe(true);
		expect(isJsonObjectLine('[1]')).toBe(false);
		expect(isJsonObjectLine('"text"')).toBe(false);
		expect(isJsonObjectLine('42')).toBe(false);
		expect(isJsonObjectLine('{"level":30')).toBe(false);
		expect(isJsonObjectLine('{not json}')).toBe(false);
	});
});

describe('createLineRelay', () => {
	it('passes the JSON records of Directus through unchanged', () => {
		const { lines, write } = capture();
		const relay = createLineRelay('server', write, () => 1);
		relay.relay(DIRECTUS_RECORD, 'stdout');
		relay.relay(`${DIRECTUS_RECORD}\r`, 'stderr');
		expect(lines).toEqual([DIRECTUS_RECORD, DIRECTUS_RECORD]);
	});

	it('turns the messages of pm2-runtime into records at the level of their console method', () => {
		const { lines, write } = capture();
		const relay = createLineRelay('server', write, () => 7);
		relay.relay('2026-12-09T12:18:24: PM2 log: Launching in no daemon mode', 'stdout');
		relay.relay(
			'2026-12-09T12:18:24: PM2 log: App [directus:0] starting in -cluster mode-',
			'stdout',
		);
		relay.relay('2026-12-09T12:18:27: PM2 info: App [directus:0] online', 'stdout');
		relay.relay('2026-12-09T12:19:00: PM2 warn: App [directus:0] restarting', 'stdout');
		relay.relay('2026-12-09T12:19:01: PM2 error: App [directus:0] exited with code [1]', 'stderr');
		expect(records(lines)).toEqual([
			{
				level: 30,
				time: 7,
				component: 'pm2',
				stream: 'stdout',
				msg: 'Launching in no daemon mode',
			},
			{
				level: 30,
				time: 7,
				component: 'pm2',
				stream: 'stdout',
				msg: 'App [directus:0] starting in -cluster mode-',
			},
			{ level: 30, time: 7, component: 'pm2', stream: 'stdout', msg: 'App [directus:0] online' },
			{
				level: 40,
				time: 7,
				component: 'pm2',
				stream: 'stdout',
				msg: 'App [directus:0] restarting',
			},
			{
				level: 50,
				time: 7,
				component: 'pm2',
				stream: 'stderr',
				msg: 'App [directus:0] exited with code [1]',
			},
		]);
	});

	it('logs any other line with the component, at info from stdout and warn from stderr', () => {
		const { lines, write } = capture();
		const relay = createLineRelay('bootstrap', write, () => 3);
		relay.relay('plain text', 'stdout');
		relay.relay('(node:19) [DEP0005] DeprecationWarning: Buffer() is deprecated', 'stderr');
		relay.relay('[1, 2]', 'stdout');
		expect(records(lines)).toEqual([
			{ level: 30, time: 3, component: 'bootstrap', stream: 'stdout', msg: 'plain text' },
			{
				level: 40,
				time: 3,
				component: 'bootstrap',
				stream: 'stderr',
				msg: '(node:19) [DEP0005] DeprecationWarning: Buffer() is deprecated',
			},
			{ level: 30, time: 3, component: 'bootstrap', stream: 'stdout', msg: '[1, 2]' },
		]);
	});

	it('drops blank lines', () => {
		const { lines, write } = capture();
		const relay = createLineRelay('server', write);
		relay.relay('', 'stdout');
		relay.relay('   \t', 'stderr');
		expect(lines).toEqual([]);
	});
});

describe('relayOutput', () => {
	it('relays lines split across chunks and settles once both streams end', async () => {
		const { lines, write } = capture();
		const stdout = new PassThrough();
		const stderr = new PassThrough();
		const relayed = relayOutput(
			{ stdout, stderr },
			createLineRelay('server', write, () => 5),
		);

		stdout.write(DIRECTUS_RECORD.slice(0, 20));
		stdout.write(`${DIRECTUS_RECORD.slice(20)}\n2026-12-09T12:18:24: PM2 log: Launch`);
		stdout.write('ing in no daemon mode\n');
		stderr.write('warning without a line terminator');
		stdout.end();
		stderr.end();
		await relayed;

		expect(lines).toHaveLength(3);
		expect(lines[0]).toBe(DIRECTUS_RECORD);
		expect(records(lines.slice(1))).toEqual(
			expect.arrayContaining([
				{
					level: 30,
					time: 5,
					component: 'pm2',
					stream: 'stdout',
					msg: 'Launching in no daemon mode',
				},
				{
					level: 40,
					time: 5,
					component: 'server',
					stream: 'stderr',
					msg: 'warning without a line terminator',
				},
			]),
		);
	});

	it('settles when a stream is destroyed without ending', async () => {
		const { write } = capture();
		const stdout = new PassThrough();
		const stderr = new PassThrough();
		const relayed = relayOutput({ stdout, stderr }, createLineRelay('server', write));
		stdout.destroy();
		stderr.end();
		await expect(relayed).resolves.toBeUndefined();
	});
});
