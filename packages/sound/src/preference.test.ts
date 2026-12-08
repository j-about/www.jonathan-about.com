import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	getLocalStorage,
	isSoundEnabled,
	type PreferenceStorage,
	parseSoundPreference,
	readSoundPreference,
	SOUND_PREFERENCE_KEY,
	toSoundPreference,
	writeSoundPreference,
} from './preference.ts';

class MemoryStorage implements PreferenceStorage {
	readonly items = new Map<string, string>();

	getItem(key: string): string | null {
		return this.items.get(key) ?? null;
	}

	setItem(key: string, value: string): void {
		this.items.set(key, value);
	}
}

const failingStorage: PreferenceStorage = {
	getItem: () => {
		throw new Error('SecurityError: storage is blocked');
	},
	setItem: () => {
		throw new Error('QuotaExceededError: storage is full');
	},
};

describe('readSoundPreference', () => {
	it('defaults to on when nothing is stored', () => {
		expect(readSoundPreference(new MemoryStorage())).toBe('on');
	});

	it('reads the stored value under ja:sound', () => {
		const storage = new MemoryStorage();
		storage.setItem('ja:sound', 'off');
		expect(SOUND_PREFERENCE_KEY).toBe('ja:sound');
		expect(readSoundPreference(storage)).toBe('off');
		storage.setItem('ja:sound', 'on');
		expect(readSoundPreference(storage)).toBe('on');
	});

	it('falls back to on for unknown values', () => {
		const storage = new MemoryStorage();
		storage.setItem('ja:sound', 'OFF');
		expect(readSoundPreference(storage)).toBe('on');
		expect(parseSoundPreference('false')).toBe('on');
		expect(parseSoundPreference(null)).toBe('on');
		expect(parseSoundPreference(undefined)).toBe('on');
	});

	it('falls back to on when storage is missing or throws', () => {
		expect(readSoundPreference(null)).toBe('on');
		expect(readSoundPreference(undefined)).toBe('on');
		expect(readSoundPreference(failingStorage)).toBe('on');
	});
});

describe('writeSoundPreference', () => {
	it('stores the preference and reports success', () => {
		const storage = new MemoryStorage();
		expect(writeSoundPreference(storage, 'off')).toBe(true);
		expect(storage.items.get('ja:sound')).toBe('off');
		expect(readSoundPreference(storage)).toBe('off');
	});

	it('reports failure instead of throwing', () => {
		expect(writeSoundPreference(failingStorage, 'off')).toBe(false);
		expect(writeSoundPreference(null, 'on')).toBe(false);
	});
});

describe('conversions', () => {
	it('maps the preference to the engine flag and back', () => {
		expect(isSoundEnabled('on')).toBe(true);
		expect(isSoundEnabled('off')).toBe(false);
		expect(toSoundPreference(true)).toBe('on');
		expect(toSoundPreference(false)).toBe('off');
	});
});

describe('getLocalStorage', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('returns null without a window, as during server rendering', () => {
		expect(typeof window).toBe('undefined');
		expect(getLocalStorage()).toBeNull();
	});

	it('returns null when reading localStorage throws', () => {
		const blocked = Object.defineProperty({}, 'localStorage', {
			get: () => {
				throw new Error('SecurityError: access denied');
			},
		});
		vi.stubGlobal('window', blocked);
		expect(getLocalStorage()).toBeNull();
	});

	it('returns null when the window has no localStorage', () => {
		vi.stubGlobal('window', {});
		expect(getLocalStorage()).toBeNull();
	});

	it('returns the page storage when it is available', () => {
		const storage = new MemoryStorage();
		vi.stubGlobal('window', { localStorage: storage });
		expect(getLocalStorage()).toBe(storage);
	});
});
