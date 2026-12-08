/**
 * Build configuration read by `directus-extension build`: bundles the
 * terminal font into the extension script (see `@jonathan-about/studio/build`).
 */
import { inlineFontPlugin } from '@jonathan-about/studio/build';

export default {
	plugins: [inlineFontPlugin()],
};
