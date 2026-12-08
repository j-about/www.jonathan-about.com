import { describe, expect, it } from 'vitest';
import { createLogger, errorFields } from '../../src/runtime/log.ts';

function capture(): { lines: unknown[]; write: (line: string) => void } {
	const lines: unknown[] = [];
	return {
		lines,
		write: (line) => {
			expect(line.endsWith('\n')).toBe(true);
			lines.push(JSON.parse(line));
		},
	};
}

describe('createLogger', () => {
	it('writes one JSON record per line with pino levels', () => {
		const { lines, write } = capture();
		const logger = createLogger({ component: 'startup' }, write, () => 1000);
		logger.debug('d');
		logger.info('i', { step: 'seed' });
		logger.warn('w');
		logger.error('e');
		expect(lines).toEqual([
			{ level: 20, time: 1000, component: 'startup', msg: 'd' },
			{ level: 30, time: 1000, component: 'startup', step: 'seed', msg: 'i' },
			{ level: 40, time: 1000, component: 'startup', msg: 'w' },
			{ level: 50, time: 1000, component: 'startup', msg: 'e' },
		]);
	});

	it('adds the fields of a child logger to its records', () => {
		const { lines, write } = capture();
		createLogger({ component: 'startup' }, write, () => 1)
			.child({ step: 'configure' })
			.info('x');
		expect(lines).toEqual([
			{ level: 30, time: 1, component: 'startup', step: 'configure', msg: 'x' },
		]);
	});

	it('keeps the message under msg even when a field uses that name', () => {
		const { lines, write } = capture();
		createLogger({}, write, () => 1).info('kept', { msg: 'overridden' });
		expect(lines).toEqual([{ level: 30, time: 1, msg: 'kept' }]);
	});
});

describe('errorFields', () => {
	it('serialises an error with its cause', () => {
		const fields = errorFields(new TypeError('outer', { cause: new Error('inner') }));
		expect(fields).toMatchObject({
			type: 'TypeError',
			message: 'outer',
			cause: { type: 'Error', message: 'inner' },
		});
		expect(typeof fields.stack).toBe('string');
	});

	it('describes a thrown value that is not an error', () => {
		expect(errorFields('boom')).toEqual({ type: 'string', message: 'boom' });
	});
});
