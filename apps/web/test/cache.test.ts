import { describe, expect, it } from 'vitest';
import { ContentCache } from '../app/server/cache.server.ts';
import { ContentUnavailableError } from '../app/server/errors.server.ts';

interface Clock {
	now: number;
}

interface Source {
	calls: number;
	fail: boolean;
	value: string;
	load(): Promise<string>;
}

function createSource(value: string): Source {
	const source: Source = {
		calls: 0,
		fail: false,
		value,
		async load() {
			source.calls += 1;
			if (source.fail) {
				throw new Error('Directus unreachable');
			}
			return source.value;
		},
	};
	return source;
}

function createCache(clock: Clock, errors: [string, boolean][] = []): ContentCache {
	return new ContentCache({
		maxAgeMs: 300_000,
		retryDelayMs: 5_000,
		now: () => clock.now,
		onLoadError: (resource, _error, servingStale) => {
			errors.push([resource, servingStale]);
		},
	});
}

/** Lets background loads settle. */
async function settle(): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('ContentCache', () => {
	it('loads once and serves the cached value while it is fresh', async () => {
		const clock = { now: 0 };
		const source = createSource('v1');
		const cell = createCache(clock).cell('layout', () => source.load());

		expect(await cell.read()).toBe('v1');
		source.value = 'v2';
		clock.now = 299_999;
		expect(await cell.read()).toBe('v1');
		expect(source.calls).toBe(1);
	});

	it('shares one load between concurrent reads', async () => {
		const source = createSource('v1');
		const cell = createCache({ now: 0 }).cell('layout', () => source.load());

		const values = await Promise.all([cell.read(), cell.read(), cell.read()]);
		expect(values).toEqual(['v1', 'v1', 'v1']);
		expect(source.calls).toBe(1);
	});

	it('serves the stale value and reloads in the background after five minutes', async () => {
		const clock = { now: 0 };
		const source = createSource('v1');
		const cell = createCache(clock).cell('layout', () => source.load());
		await cell.read();

		source.value = 'v2';
		clock.now = 300_000;
		expect(await cell.read()).toBe('v1');
		await settle();
		expect(source.calls).toBe(2);
		expect(await cell.read()).toBe('v2');
	});

	it('keeps serving the stale value while the source is down', async () => {
		const clock = { now: 0 };
		const errors: [string, boolean][] = [];
		const source = createSource('v1');
		const cell = createCache(clock, errors).cell('layout', () => source.load());
		await cell.read();

		source.fail = true;
		clock.now = 400_000;
		expect(await cell.read()).toBe('v1');
		await settle();
		expect(errors).toEqual([['layout', true]]);

		clock.now = 401_000;
		expect(await cell.read()).toBe('v1');
		await settle();
		expect(source.calls).toBe(2);

		clock.now = 406_000;
		expect(await cell.read()).toBe('v1');
		await settle();
		expect(source.calls).toBe(3);
	});

	it('raises ContentUnavailableError when nothing is cached and the load fails', async () => {
		const clock = { now: 0 };
		const errors: [string, boolean][] = [];
		const source = createSource('v1');
		source.fail = true;
		const cell = createCache(clock, errors).cell('projects', () => source.load());

		await expect(cell.read()).rejects.toBeInstanceOf(ContentUnavailableError);
		expect(errors).toEqual([['projects', false]]);

		clock.now = 1_000;
		await expect(cell.read()).rejects.toMatchObject({ resource: 'projects' });
		expect(source.calls).toBe(1);

		source.fail = false;
		clock.now = 5_000;
		expect(await cell.read()).toBe('v1');
	});

	it('waits for a fresh load after an invalidation', async () => {
		const clock = { now: 0 };
		const source = createSource('v1');
		const cache = createCache(clock);
		const cell = cache.cell('layout', () => source.load());
		await cell.read();

		source.value = 'v2';
		cache.invalidate();
		expect(await cell.read()).toBe('v2');
		expect(source.calls).toBe(2);
		expect(cache.generation).toBe(1);
	});

	it('falls back to the invalidated value when the fresh load fails', async () => {
		const clock = { now: 0 };
		const errors: [string, boolean][] = [];
		const source = createSource('v1');
		const cache = createCache(clock, errors);
		const cell = cache.cell('layout', () => source.load());
		await cell.read();

		source.fail = true;
		cache.invalidate();
		expect(await cell.read()).toBe('v1');
		expect(errors).toEqual([['layout', true]]);
	});

	it('never lets a load started before an invalidation replace a newer value', async () => {
		const clock = { now: 0 };
		const cache = createCache(clock);
		const releases: ((value: string) => void)[] = [];
		const cell = cache.cell(
			'layout',
			() =>
				new Promise<string>((resolve) => {
					releases.push(resolve);
				}),
		);

		const first = cell.read();
		cache.invalidate();
		const second = cell.read();
		releases[1]?.('new');
		expect(await second).toBe('new');
		releases[0]?.('old');
		expect(await first).toBe('old');
		expect(await cell.read()).toBe('new');
	});

	it('loads without the cache in preview mode', async () => {
		const source = createSource('v1');
		const cell = createCache({ now: 0 }).cell('layout', () => source.load());
		await cell.read();

		source.value = 'draft';
		expect(await cell.load()).toBe('draft');
		expect(await cell.read()).toBe('v1');
	});
});
