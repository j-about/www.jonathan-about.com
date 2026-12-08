/** Intro settings and profile name of the content seed, the reference values of the tests. */
import content from '../../../seed/content.json' with { type: 'json' };

/** A fresh copy of the seeded `intro_settings` values, as the Studio form holds them. */
export function seededIntroValues(): Record<string, unknown> {
	return structuredClone(content.intro_settings);
}

export const seededFullName = content.profile.full_name;

/**
 * Absolute times of the seeded timeline, measured from the click on
 * "connect", as `docs/content-model.md` lists them.
 */
export const SEEDED = {
	phase3StartMs: 6800,
	lettersInStartMs: 7200,
	lettersInEndMs: 8400,
	lettersOutStartMs: 9600,
	phase4StartMs: 10600,
	phase5StartMs: 17650,
	message1TypingEndMs: 18670,
	message2StartMs: 21070,
	phase5EndMs: 24930,
	totalMs: 59830,
	/** Letters of "JONATHAN ABOUT". */
	letterCount: 13,
} as const;
