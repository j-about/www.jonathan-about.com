/**
 * In-memory content cache with stale-while-revalidate semantics.
 *
 * The cache holds one cell per resource (the layout, the skills, the
 * projects…). A cell keeps the last value its loader returned:
 *
 * - while the value is younger than `maxAgeMs`, it is served as is;
 * - once it is older, it is still served, and one background reload starts;
 *   a failed reload keeps the old value, so content stays online while
 *   Directus is unreachable;
 * - `invalidate()` (the revalidation webhook) marks every value as invalid:
 *   the next read waits for a fresh load and falls back to the invalid value
 *   only when that load fails;
 * - an empty cell whose load fails raises `ContentUnavailableError`.
 *
 * Concurrent reads share one load. After a failed load, no new load starts
 * for `retryDelayMs`: reads answer at once from the old value, or fail at once
 * when there is none, instead of each waiting for an unreachable Directus.
 * The cache lives in the process memory and is empty after a restart.
 */

import { ContentUnavailableError } from './errors.server.ts';

export interface ContentCacheOptions {
	/** Age after which a value is reloaded in the background. */
	readonly maxAgeMs: number;
	/** Time after a failed load during which no new load starts. */
	readonly retryDelayMs: number;
	readonly now?: () => number;
	/** Called when a load fails; the error does not propagate when an older value can be served. */
	readonly onLoadError?: (resource: string, error: unknown, servingStale: boolean) => void;
}

interface StoredValue<T> {
	readonly value: T;
	readonly loadedAt: number;
	/** Cache generation the load started in; older generations are invalid. */
	readonly generation: number;
}

interface PendingLoad<T> {
	readonly promise: Promise<T>;
	readonly generation: number;
}

export interface CacheCell<T> {
	/** Name of the resource, used in errors and logs. */
	readonly resource: string;
	/** Returns the cached value, loading it when needed (see the module documentation). */
	read(): Promise<T>;
	/** Loads the resource without reading or writing the cache (preview mode). */
	load(): Promise<T>;
}

export class ContentCache {
	readonly #options: ContentCacheOptions;
	readonly #now: () => number;
	#generation = 0;

	constructor(options: ContentCacheOptions) {
		this.#options = options;
		this.#now = options.now ?? Date.now;
	}

	/** Current generation; incremented by every invalidation. */
	get generation(): number {
		return this.#generation;
	}

	/** Marks every cached value as invalid. */
	invalidate(): void {
		this.#generation += 1;
	}

	/** Creates the cell of one resource. */
	cell<T>(resource: string, loader: () => Promise<T>): CacheCell<T> {
		let stored: StoredValue<T> | null = null;
		let pending: PendingLoad<T> | null = null;
		let lastFailureAt: number | null = null;

		const inRetryDelay = (): boolean =>
			lastFailureAt !== null && this.#now() - lastFailureAt < this.#options.retryDelayMs;

		const startLoad = (): Promise<T> => {
			const generation = this.#generation;
			if (pending !== null && pending.generation === generation) {
				return pending.promise;
			}
			const promise = loader().then(
				(value) => {
					if (stored === null || stored.generation <= generation) {
						stored = { value, loadedAt: this.#now(), generation };
					}
					lastFailureAt = null;
					return value;
				},
				(error: unknown) => {
					lastFailureAt = this.#now();
					throw error;
				},
			);
			const load: PendingLoad<T> = { promise, generation };
			pending = load;
			const clear = (): void => {
				if (pending === load) {
					pending = null;
				}
			};
			promise.then(clear, clear);
			return promise;
		};

		const read = async (): Promise<T> => {
			const current = stored;
			if (current === null) {
				if (inRetryDelay() && pending === null) {
					throw new ContentUnavailableError(resource);
				}
				try {
					return await startLoad();
				} catch (error) {
					this.#options.onLoadError?.(resource, error, false);
					throw new ContentUnavailableError(resource, { cause: error });
				}
			}

			if (current.generation !== this.#generation) {
				if (inRetryDelay() && pending === null) {
					return current.value;
				}
				try {
					return await startLoad();
				} catch (error) {
					this.#options.onLoadError?.(resource, error, true);
					return current.value;
				}
			}

			if (this.#now() - current.loadedAt >= this.#options.maxAgeMs && !inRetryDelay()) {
				startLoad().catch((error: unknown) => {
					this.#options.onLoadError?.(resource, error, true);
				});
			}
			return current.value;
		};

		return { resource, read, load: loader };
	}
}
