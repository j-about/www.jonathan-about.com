/**
 * Hook `intro-validation`: rejects a create or an update of `intro_settings`
 * whose boot messages or phase 6 cuts break their limits, before Directus
 * stores it. Directus field validation cannot reach the items of a JSON list.
 * The error names the field, so the Studio lists the field with its
 * validation message in the notice above the form and keeps the edits
 * unsaved.
 *
 * `defineHook` only types the hook: the SDK is not provided to API
 * extensions at runtime, and the hook does not call it.
 */

import type { defineHook } from '@directus/extensions-sdk';
import { registerIntroValidation } from './hook.ts';

const hook: Parameters<typeof defineHook>[0] = ({ filter }) => {
	registerIntroValidation(filter);
};

export default hook;
