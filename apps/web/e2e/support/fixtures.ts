/**
 * The `test` of the browser tests: Playwright's, with two additions.
 *
 * - `introSeen` (default true) adds the session cookie that marks the intro
 *   as seen to every browser context, so pages show the terminal at once, as
 *   for a visitor who has seen the gate in this browser session. Tests of the
 *   gate set it to false with `test.use({ introSeen: false })`.
 * - Every uncaught error of a page of the context fails the test, except
 *   those the test expects (`pageErrors`, by message, in order).
 */

import { test as base, expect } from '@playwright/test';
import { stackEnvironment } from './stack.ts';

/** Session cookie that marks the intro as seen (`app/lib/gate.ts`). */
export const INTRO_SEEN_COOKIE = { name: 'ja_intro', value: 'seen' } as const;

export interface ExperienceOptions {
	readonly introSeen: boolean;
	/** Messages of the uncaught errors the test expects of its pages, in order. */
	readonly pageErrors: readonly string[];
}

export const test = base.extend<ExperienceOptions>({
	introSeen: [true, { option: true }],
	pageErrors: [[], { option: true }],
	context: async ({ context, introSeen, pageErrors }, use) => {
		if (introSeen) {
			await context.addCookies([{ ...INTRO_SEEN_COOKIE, url: stackEnvironment().webUrl }]);
		}
		const errors: string[] = [];
		context.on('weberror', (error) => {
			errors.push(error.error().message);
		});
		await use(context);
		expect(errors, 'uncaught errors in the page').toEqual(pageErrors);
	},
});

export { expect };
