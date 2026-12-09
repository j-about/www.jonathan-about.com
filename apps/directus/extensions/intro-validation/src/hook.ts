/**
 * Registration of the `intro_settings` checks on the filter events Directus
 * emits before it stores a created or an updated item.
 */

import { FailedValidationError } from './failed-validation.ts';
import { introSettingsFailures } from './payload.ts';

export const EVENTS = ['intro_settings.items.create', 'intro_settings.items.update'] as const;

/**
 * Throws the failures of the payload, as a list like Directus's own
 * validation, or returns the payload unchanged.
 */
export function checkIntroSettings<T>(payload: T): T {
	const failures = introSettingsFailures(payload);
	if (failures.length > 0) {
		throw failures.map((failure) => new FailedValidationError(failure));
	}
	return payload;
}

/** Registers the check on each event with the `filter` function Directus gives a hook. */
export function registerIntroValidation(
	filter: (event: string, handler: <T>(payload: T) => T) => void,
): void {
	for (const event of EVENTS) {
		filter(event, checkIntroSettings);
	}
}
