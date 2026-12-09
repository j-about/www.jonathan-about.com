/**
 * Route data held by the client: the data of the current location and of
 * the location being navigated to, read by the components through React's
 * `use()` (`app/lib/route-data-context.tsx`).
 *
 * Entries are keyed by revision and data key (`dataKey`: the path and the
 * search parameters without `page`). Reading a key the store does not hold
 * fetches it from the data endpoint; the components suspend until it
 * arrives, and the navigation's transition keeps the current page on screen
 * meanwhile. Once a location is shown, `retain` drops every other entry, so
 * a later visit loads fresh data, and a revalidation is a read of the same
 * key at the next revision.
 *
 * A fetch never rejects: a network failure, or a response that is not route
 * data, becomes the 500 result. A result without layout (content
 * unavailable) keeps the last layout shown, so that the terminal stays in
 * place around the error output.
 */

import { dataUrl, isRouteData, type LayoutData, type RouteData } from './route-data.ts';

/** A promise whose outcome React's `use()` reads synchronously once it is settled. */
export type TrackedPromise<T> = Promise<T> & {
	status: 'pending' | 'fulfilled';
	value?: T;
};

/** A settled promise of `value`, read synchronously by `use()`. */
export function fulfilled<T>(value: T): TrackedPromise<T> {
	return Object.assign(Promise.resolve(value), { status: 'fulfilled' as const, value });
}

/** `promise`, marked fulfilled with its value once it resolves; it must never reject. */
export function tracked<T>(promise: Promise<T>): TrackedPromise<T> {
	const result: TrackedPromise<T> = Object.assign(promise, { status: 'pending' as const });
	void promise.then((value) => {
		result.status = 'fulfilled';
		result.value = value;
	});
	return result;
}

/** Loads the route data of a data key; resolves to the 500 result rather than rejecting. */
export type RouteDataLoader = (key: string) => Promise<RouteData>;

const ERROR_DATA: RouteData = { layout: null, page: { kind: 'error' } };

/** Fetches the route data of `key` from the data endpoint. */
export async function fetchRouteData(key: string): Promise<RouteData> {
	let response: Response;
	try {
		response = await fetch(dataUrl(key), { headers: { Accept: 'application/json' } });
	} catch {
		return ERROR_DATA;
	}
	let value: unknown;
	try {
		value = await response.json();
	} catch {
		return ERROR_DATA;
	}
	return isRouteData(value) ? value : ERROR_DATA;
}

export interface RouteDataStore {
	/** Route data of `key` at `revision`, fetched when the store does not hold it. */
	read(key: string, revision: number): TrackedPromise<RouteData>;
	/** Drops every entry but the one of `key` at `revision`. */
	retain(key: string, revision: number): void;
}

export interface RouteDataStoreOptions {
	/** Data key of the document's location. */
	readonly key: string;
	/** Route data of the document's location, embedded in the document. */
	readonly data: RouteData;
	readonly load?: RouteDataLoader;
}

function entryKey(key: string, revision: number): string {
	return `${revision} ${key}`;
}

export function createRouteDataStore(options: RouteDataStoreOptions): RouteDataStore {
	const load = options.load ?? fetchRouteData;
	const entries = new Map<string, TrackedPromise<RouteData>>([
		[entryKey(options.key, 0), fulfilled(options.data)],
	]);
	let lastLayout: LayoutData | null = options.data.layout;
	let lastLayoutJson = JSON.stringify(lastLayout);

	/** Keeps the layout object while its content is unchanged, so that nothing re-renders for it. */
	const withLayout = (data: RouteData): RouteData => {
		if (data.layout === null) {
			return { layout: lastLayout, page: data.page };
		}
		const json = JSON.stringify(data.layout);
		if (json === lastLayoutJson) {
			return { layout: lastLayout, page: data.page };
		}
		lastLayout = data.layout;
		lastLayoutJson = json;
		return data;
	};

	const loadSafely = async (key: string): Promise<RouteData> => {
		try {
			return withLayout(await load(key));
		} catch {
			return withLayout(ERROR_DATA);
		}
	};

	return {
		read(key, revision) {
			const id = entryKey(key, revision);
			const held = entries.get(id);
			if (held !== undefined) {
				return held;
			}
			const entry = tracked(loadSafely(key));
			entries.set(id, entry);
			return entry;
		},
		retain(key, revision) {
			const id = entryKey(key, revision);
			for (const held of entries.keys()) {
				if (held !== id) {
					entries.delete(held);
				}
			}
		},
	};
}
