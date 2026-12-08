/**
 * Public contract of the sound engine.
 *
 * Every sound is synthesised with the Web Audio API. The website creates one
 * engine per page load, keeps it across client-side navigation, and passes it
 * to the intro engine.
 */

/** Synthesised sound, created once per page load and kept across client-side navigation. */
export interface SoundEngine {
	/** Whether sound is switched on by the visitor's preference. */
	readonly enabled: boolean;
	/** Switches sound on or off; switching off silences everything at once. */
	setEnabled(enabled: boolean): void;
	/** Creates or resumes the audio context; must be called from a user gesture. */
	unlock(): Promise<void>;
	/** CRT power-on thump with a short degauss swell. */
	powerOn(): void;
	/** Starts the continuous low hum if it is not already playing. */
	startHum(): void;
	stopHum(): void;
	/** Burst of static crackle, for hard cuts and the dive. */
	crackle(durationMs: number): void;
	/** Soft tick of one typed character. */
	tick(): void;
	/** Suspends or resumes all audio, for example while the tab is hidden. */
	setSuspended(suspended: boolean): void;
	/** When true, crackle and ticks are muted while the thump and the hum still play. */
	setReducedMotion(reducedMotion: boolean): void;
}
