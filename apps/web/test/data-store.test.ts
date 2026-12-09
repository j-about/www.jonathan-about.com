import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	createRouteDataStore,
	fetchRouteData,
	type TrackedPromise,
} from '../app/lib/data-store.ts';
import type { LayoutData, RouteData } from '../app/lib/route-data.ts';
import { LABELS, PAGES } from './fixtures.ts';

const LAYOUT: LayoutData = {
	chrome: { labels: LABELS, pages: PAGES, tracking: null },
	commands: { projects: [], help: [] },
	intro: null,
	siteName: 'Jane Doe',
};

function notFound(command: string, layout: LayoutData | null = LAYOUT): RouteData {
	return { layout, page: { kind: 'not-found', command, suggestions: [] } };
}

const INITIAL = notFound('initial');

async function settled(promise: TrackedPromise<RouteData>): Promise<RouteData> {
	const value = await promise;
	expect(promise.status).toBe('fulfilled');
	return value;
}

describe('createRouteDataStore', () => {
	it('holds the data of the document, read synchronously', () => {
		const load = vi.fn<(key: string) => Promise<RouteData>>();
		const store = createRouteDataStore({ key: '/skills', data: INITIAL, load });
		const entry = store.read('/skills', 0);
		expect(entry.status).toBe('fulfilled');
		expect(entry.value).toBe(INITIAL);
		expect(load).not.toHaveBeenCalled();
	});

	it('loads a key it does not hold once, and marks it fulfilled', async () => {
		const load = vi.fn(async (key: string) => notFound(key));
		const store = createRouteDataStore({ key: '/', data: INITIAL, load });
		const first = store.read('/projects', 0);
		expect(first.status).toBe('pending');
		expect(store.read('/projects', 0)).toBe(first);
		expect((await settled(first)).page).toEqual(notFound('/projects').page);
		expect(load).toHaveBeenCalledTimes(1);
		expect(load).toHaveBeenCalledWith('/projects');
	});

	it('loads the same key again at the next revision', async () => {
		const load = vi.fn(async (key: string) => notFound(key));
		const store = createRouteDataStore({ key: '/skills', data: INITIAL, load });
		await settled(store.read('/skills', 1));
		expect(load).toHaveBeenCalledWith('/skills');
		expect(store.read('/skills', 0).value).toBe(INITIAL);
	});

	it('drops every other entry once a location is shown', async () => {
		const load = vi.fn(async (key: string) => notFound(key));
		const store = createRouteDataStore({ key: '/skills', data: INITIAL, load });
		await settled(store.read('/projects', 0));
		store.retain('/projects', 0);
		await settled(store.read('/skills', 0));
		expect(load).toHaveBeenCalledTimes(2);
		expect(load).toHaveBeenLastCalledWith('/skills');
		await settled(store.read('/projects', 0));
		expect(load).toHaveBeenCalledTimes(2);
	});

	it('keeps the last layout for a result without one', async () => {
		const load = vi.fn(
			async (): Promise<RouteData> => ({
				layout: null,
				page: { kind: 'unavailable' },
			}),
		);
		const store = createRouteDataStore({ key: '/', data: INITIAL, load });
		const data = await settled(store.read('/skills', 0));
		expect(data).toEqual({ layout: LAYOUT, page: { kind: 'unavailable' } });
	});

	it('keeps the layout object while its content is unchanged', async () => {
		const load = vi.fn(async (key: string) => notFound(key, structuredClone(LAYOUT)));
		const store = createRouteDataStore({ key: '/', data: INITIAL, load });
		expect((await settled(store.read('/skills', 0))).layout).toBe(INITIAL.layout);
		const renamed = { ...LAYOUT, siteName: 'John Doe' };
		load.mockResolvedValueOnce(notFound('/legal', renamed));
		expect((await settled(store.read('/legal', 0))).layout).toBe(renamed);
	});

	it('turns a failed load into the 500 result', async () => {
		const load = vi.fn(async (): Promise<RouteData> => {
			throw new TypeError('Failed to fetch');
		});
		const store = createRouteDataStore({ key: '/', data: INITIAL, load });
		expect(await settled(store.read('/skills', 0))).toEqual({
			layout: LAYOUT,
			page: { kind: 'error' },
		});
	});
});

describe('fetchRouteData', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('requests the data endpoint and keeps the result whatever its status', async () => {
		const fetchMock = vi.fn(async () => Response.json(notFound('nope'), { status: 404 }));
		vi.stubGlobal('fetch', fetchMock);
		expect(await fetchRouteData('/nope?a=1')).toEqual(notFound('nope'));
		expect(fetchMock).toHaveBeenCalledWith('/_data/nope?a=1', {
			headers: { Accept: 'application/json' },
		});
	});

	it('gives the 500 result for a network failure', async () => {
		vi.stubGlobal('fetch', async () => {
			throw new TypeError('Failed to fetch');
		});
		expect(await fetchRouteData('/')).toEqual({ layout: null, page: { kind: 'error' } });
	});

	it('gives the 500 result for a response that is not route data', async () => {
		vi.stubGlobal('fetch', async () => new Response('<html>Bad Gateway</html>', { status: 502 }));
		expect(await fetchRouteData('/')).toEqual({ layout: null, page: { kind: 'error' } });
		vi.stubGlobal('fetch', async () => Response.json({ hello: 'world' }));
		expect(await fetchRouteData('/')).toEqual({ layout: null, page: { kind: 'error' } });
	});
});
