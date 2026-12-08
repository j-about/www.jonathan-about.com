/**
 * Build configuration read by `directus-extension build`: bundles the
 * terminal font into the extension script (see `@jonathan-about/studio/rollup`).
 */
import { inlineFontPlugin } from '@jonathan-about/studio/rollup';

export default {
	plugins: [inlineFontPlugin()],
};
