import { describe, expect, it } from 'vitest';
import {
	defaultTitle,
	type ProfileApi,
	ProfileNameError,
	readProfileName,
} from '../src/profile.ts';

function apiAnswering(answer: () => Promise<{ data: unknown }>): ProfileApi & {
	readonly requests: { url: string; params: unknown }[];
} {
	const requests: { url: string; params: unknown }[] = [];
	return {
		requests,
		get(url, config) {
			requests.push({ url, params: config.params });
			return answer();
		},
	};
}

describe('readProfileName', () => {
	it('reads the full name of the profile singleton', async () => {
		const api = apiAnswering(() =>
			Promise.resolve({ data: { data: { full_name: ' Jonathan About ' } } }),
		);
		await expect(readProfileName(api)).resolves.toBe('Jonathan About');
		expect(api.requests).toEqual([{ url: '/items/profile', params: { fields: ['full_name'] } }]);
	});

	it.each([{ data: null }, { data: { full_name: '' } }, { data: { full_name: 42 } }, {}, null])(
		'refuses the answer %j',
		async (body) => {
			const api = apiAnswering(() => Promise.resolve({ data: body }));
			await expect(readProfileName(api)).rejects.toThrow(ProfileNameError);
		},
	);

	it('wraps a failed request', async () => {
		const failure = new Error('403');
		const api = apiAnswering(() => Promise.reject(failure));
		const error = await readProfileName(api).catch((caught: unknown) => caught);
		expect(error).toBeInstanceOf(ProfileNameError);
		expect(error instanceof ProfileNameError && error.cause).toBe(failure);
	});
});

describe('defaultTitle', () => {
	it('is the profile name in capitals', () => {
		expect(defaultTitle('Jonathan About')).toBe('JONATHAN ABOUT');
	});
});
