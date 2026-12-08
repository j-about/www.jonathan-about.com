/**
 * Content of the intro, resolved from the `intro_settings` singleton and the
 * profile.
 *
 * - Title: `title_text`, or the profile's full name in capitals.
 * - Traced number: `traced_number`, or the profile's E.164 phone in display
 *   form (`+33 1 83 64 45 80`).
 * - Dive digit: `dive_digit_index`, or the last digit of the traced number;
 *   an index beyond the last digit falls back to the last digit.
 * - Timing: the stored durations and cues, checked by `computeIntroTimeline`.
 *
 * When no title or no digit can be found, or the timing is inconsistent, the
 * website has no intro: the gate leads straight to the page.
 */

import type { IntroContent } from '@jonathan-about/intro';
import type { IntroSettings } from '@jonathan-about/shared/content';
import {
	computeIntroTimeline,
	IntroTimingError,
	introTimingFromContent,
} from '@jonathan-about/shared/intro';
import type { ProfileContent } from '../lib/content.ts';
import { countDigits, formatPhoneForDisplay } from '../lib/phone.ts';
import type { Logger } from './log.server.ts';

function trimmed(value: unknown): string {
	return typeof value === 'string' ? value.trim() : '';
}

function introTiming(settings: IntroSettings): IntroContent['timing'] | null {
	if (!Array.isArray(settings.boot_messages) || !Array.isArray(settings.phase6_cuts)) {
		return null;
	}
	const timing = introTimingFromContent(settings);
	try {
		computeIntroTimeline(timing);
	} catch (error) {
		if (error instanceof IntroTimingError) {
			return null;
		}
		throw error;
	}
	return timing;
}

export function toIntroContent(
	settings: IntroSettings,
	profile: ProfileContent,
	logger: Logger,
): IntroContent | null {
	const title = trimmed(settings.title_text) || profile.fullName.trim().toUpperCase();
	const tracedNumber = trimmed(settings.traced_number) || formatPhoneForDisplay(profile.phone);
	const timing = introTiming(settings);
	if (title === '' || tracedNumber === null || timing === null) {
		logger.warn('Intro settings unusable, the intro is skipped', {
			collection: 'intro_settings',
			title: title !== '',
			tracedNumber: tracedNumber !== null,
			timing: timing !== null,
		});
		return null;
	}
	const digits = countDigits(tracedNumber);
	if (digits === 0) {
		logger.warn('Traced number without digits, the intro is skipped', {
			collection: 'intro_settings',
		});
		return null;
	}
	const stored = settings.dive_digit_index;
	const diveDigitIndex =
		typeof stored === 'number' && Number.isInteger(stored) && stored >= 0 && stored < digits
			? stored
			: digits - 1;
	return { title, tracedNumber, diveDigitIndex, timing };
}
