/**
 * Persistence of the visitor's sound preference.
 *
 * The preference is stored as `"on"` or `"off"` under the key `ja:sound`.
 * Sound is on when nothing valid is stored. Storage can be missing or throw
 * (private browsing, blocked cookies, exhausted quota): every function here
 * absorbs those failures and falls back to the default.
 */

export const SOUND_PREFERENCE_KEY = 'ja:sound';

export type SoundPreference = 'on' | 'off';

export const DEFAULT_SOUND_PREFERENCE: SoundPreference = 'on';

/** The part of the Web Storage interface the preference needs. */
export interface PreferenceStorage {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
}

/** Parses a stored value; anything other than `"on"` or `"off"` yields the default. */
export function parseSoundPreference(value: string | null | undefined): SoundPreference {
	return value === 'on' || value === 'off' ? value : DEFAULT_SOUND_PREFERENCE;
}

/** Reads the stored preference, or the default when storage is missing, empty or failing. */
export function readSoundPreference(
	storage: PreferenceStorage | null | undefined,
): SoundPreference {
	if (storage === null || storage === undefined) {
		return DEFAULT_SOUND_PREFERENCE;
	}
	try {
		return parseSoundPreference(storage.getItem(SOUND_PREFERENCE_KEY));
	} catch {
		return DEFAULT_SOUND_PREFERENCE;
	}
}

/** Stores the preference; returns whether it was stored. */
export function writeSoundPreference(
	storage: PreferenceStorage | null | undefined,
	preference: SoundPreference,
): boolean {
	if (storage === null || storage === undefined) {
		return false;
	}
	try {
		storage.setItem(SOUND_PREFERENCE_KEY, preference);
		return true;
	} catch {
		return false;
	}
}

/** Converts between the stored preference and the engine's `enabled` flag. */
export function isSoundEnabled(preference: SoundPreference): boolean {
	return preference === 'on';
}

export function toSoundPreference(enabled: boolean): SoundPreference {
	return enabled ? 'on' : 'off';
}

/**
 * Returns the page's `localStorage`, or null when it is unavailable. Merely
 * reading `localStorage` throws a SecurityError when storage is blocked.
 * Without a `window` (server rendering, workers) the global is not read at
 * all, so that Node.js does not warn about its own experimental storage.
 */
export function getLocalStorage(): PreferenceStorage | null {
	if (typeof window !== 'object' || window === null) {
		return null;
	}
	try {
		return window.localStorage ?? null;
	} catch {
		return null;
	}
}
