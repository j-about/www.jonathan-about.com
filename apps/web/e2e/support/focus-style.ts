/**
 * The style of visible focus (`app/app.css`): the outline that
 * `:focus-visible` draws around a focused control.
 */

import type { Locator } from '@playwright/test';

/** The focus outline: 2 px, solid, in the cursor colour `#b2f7d9`. */
export const FOCUS_OUTLINE: readonly string[] = ['solid', '2px', 'rgb(178, 247, 217)'];

/** Style, width and colour of the outline of `control`, which has visible focus. */
export async function focusOutline(control: Locator): Promise<readonly string[]> {
	return control.evaluate((element) => {
		if (!element.matches(':focus-visible')) {
			throw new Error('the control does not have visible focus');
		}
		const style = getComputedStyle(element);
		return [style.outlineStyle, style.outlineWidth, style.outlineColor];
	});
}
