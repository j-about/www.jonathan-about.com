import type { RequestOptions, RestCommand } from '@directus/sdk';
import type { ContentSchema } from '@jonathan-about/shared';
import { describe, expect, it } from 'vitest';
import { createLogger } from '../../src/runtime/log.ts';
import {
	SERVICE_ACCOUNT,
	type StatementRunner,
	type SuspensionOptions,
	suspendServiceAccount,
} from '../../src/runtime/service-account.ts';

/** What happened, in order: the API request with its options, then each database statement. */
type Step =
	| { readonly kind: 'request'; readonly options: RequestOptions; readonly init: RequestInit }
	| { readonly kind: 'statement'; readonly text: string; readonly values: readonly unknown[] };

function recorder(failure: unknown): {
	steps: Step[];
	logs: unknown[];
	options: SuspensionOptions;
} {
	const steps: Step[] = [];
	const logs: unknown[] = [];
	const database: StatementRunner = {
		query: async (text, values = []) => {
			steps.push({ kind: 'statement', text, values });
			return { rows: [] };
		},
	};
	const request = async (command: RestCommand<unknown, ContentSchema>): Promise<never> => {
		const options = command();
		const init = (await options.onRequest?.({ method: options.method ?? 'GET' })) ?? {};
		steps.push({ kind: 'request', options, init });
		throw failure;
	};
	const logger = createLogger({ component: 'startup' }, (line) => {
		logs.push(JSON.parse(line));
	});
	return { steps, logs, options: { api: { request }, database, logger } };
}

describe('suspendServiceAccount', () => {
	it('suspends the account through the users API, setting its role so that Directus recounts its seats', async () => {
		const { options, steps } = recorder(new TypeError('fetch failed'));
		await suspendServiceAccount(options);
		const [request] = steps;
		if (request?.kind !== 'request') {
			throw new Error('The account was not suspended through the API first');
		}
		expect(request.options.method).toBe('PATCH');
		expect(request.options.path).toBe(`/users/${SERVICE_ACCOUNT.userId}`);
		expect(JSON.parse(String(request.options.body))).toEqual({
			status: 'suspended',
			token: null,
			role: null,
		});
		expect(request.init.signal).toBeInstanceOf(AbortSignal);
	});

	it('suspends the account in the database after the request, and warns, when the request fails', async () => {
		const failure = {
			errors: [{ message: 'Forbidden', extensions: { code: 'FORBIDDEN' } }],
			response: new Response(null, { status: 403 }),
		};
		const { options, steps, logs } = recorder(failure);
		await suspendServiceAccount(options);
		expect(steps.map((step) => step.kind)).toEqual(['request', 'statement']);
		expect(steps[1]).toEqual({
			kind: 'statement',
			text: `UPDATE directus_users SET status = 'suspended', token = NULL WHERE id = $1`,
			values: [SERVICE_ACCOUNT.userId],
		});
		expect(logs).toEqual([
			expect.objectContaining({
				level: 40,
				err: { type: 'DirectusError', status: 403, codes: ['FORBIDDEN'] },
			}),
		]);
	});

	it('suspends the account in the database when Directus cannot be reached', async () => {
		const { options, steps, logs } = recorder(new TypeError('fetch failed'));
		await suspendServiceAccount(options);
		expect(steps.map((step) => step.kind)).toEqual(['request', 'statement']);
		expect(logs).toEqual([
			expect.objectContaining({
				level: 40,
				err: expect.objectContaining({ type: 'TypeError', message: 'fetch failed' }),
			}),
		]);
	});
});
