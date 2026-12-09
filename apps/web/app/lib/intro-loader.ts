/**
 * Loader of the intro engine used by the website.
 *
 * In the browser it imports `@jonathan-about/intro` on demand, so that the
 * client build emits the engine and three.js as chunks of their own, outside
 * the scripts every page loads (`vite.config.ts`). The engine runs only in
 * the browser: in the server build `import.meta.env.SSR` is `true`, the
 * import is left out, and the loader rejects. The loader is set on both
 * sides, so the server and the client render the replay controls alike.
 */

import type { IntroLoader } from './intro-host.ts';

export const INTRO_LOADER: IntroLoader = import.meta.env.SSR
	? () => Promise.reject(new Error('The intro engine runs only in the browser'))
	: () => import('@jonathan-about/intro');
