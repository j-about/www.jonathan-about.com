export {
	createBrowserAudioContext,
	createSoundEngine,
	type SoundEngineOptions,
	type UserActivationLike,
} from './engine.ts';
export { SoundEngineError, type SoundEngineErrorCode } from './errors.ts';
export { dbToGain, gainToDb } from './levels.ts';
export {
	DEFAULT_SOUND_PREFERENCE,
	getLocalStorage,
	isSoundEnabled,
	type PreferenceStorage,
	parseSoundPreference,
	readSoundPreference,
	SOUND_PREFERENCE_KEY,
	type SoundPreference,
	toSoundPreference,
	writeSoundPreference,
} from './preference.ts';
export { createRandom, type RandomSource } from './random.ts';
export type { SoundEngine } from './types.ts';
export type {
	AudioBufferLike,
	AudioContextFactory,
	AudioContextLike,
	AudioNodeLike,
	AudioParamLike,
	BaseAudioContextLike,
} from './web-audio.ts';
