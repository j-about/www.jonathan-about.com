import { describe, expect, it } from 'vitest';
import { exitStatus } from '../../src/runtime/directus-process.ts';

describe('exitStatus', () => {
	it('keeps the status of a process that exited', () => {
		expect(exitStatus(0, null)).toBe(0);
		expect(exitStatus(1, null)).toBe(1);
	});

	it('reports a process ended by a signal as 128 plus the signal number', () => {
		expect(exitStatus(null, 'SIGTERM')).toBe(143);
		expect(exitStatus(null, 'SIGKILL')).toBe(137);
		expect(exitStatus(null, 'SIGINT')).toBe(130);
	});
});
