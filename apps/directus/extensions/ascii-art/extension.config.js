/**
 * Build configuration read by `directus-extension build`: bundles the
 * terminal font into the extension script and fails the build on an import
 * the Studio does not provide (see `@jonathan-about/studio/rollup`).
 */
import { inlineFontPlugin, studioImportsPlugin } from '@jonathan-about/studio/rollup';

export default {
	plugins: [inlineFontPlugin(), studioImportsPlugin()],
};
