/**
 * Hook `education-order`: gives an education entry created without a sort
 * value (in the Studio, the API) the place of its dates in the list, most
 * recent first, before Directus stores it. Without it, Directus stores no
 * sort value and the entry is listed last, in the Studio and on the website.
 * Dragging the entry afterwards moves it like any other.
 *
 * `defineHook` only types the hook: the SDK is not provided to API
 * extensions at runtime, and the hook does not call it.
 */

import type { defineHook } from '@directus/extensions-sdk';
import { registerEducationOrder } from './hook.ts';

const hook: Parameters<typeof defineHook>[0] = ({ filter }) => {
	registerEducationOrder(filter);
};

export default hook;
