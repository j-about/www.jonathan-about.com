/**
 * Loader of the intro engine used by the website, or `null` when the website
 * is built without one: the gate then leads straight to the page, and the
 * replay controls are disabled. The loader runs only in the browser.
 */

import type { IntroLoader } from './intro-host.ts';

export const INTRO_LOADER: IntroLoader | null = null;
