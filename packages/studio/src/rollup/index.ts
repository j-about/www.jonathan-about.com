/** Rollup plugins for the `extension.config.js` of the Studio extensions. */
export {
	FONT_MEDIA_TYPES,
	InlineFontError,
	type InlineFontPlugin,
	inlineFontModule,
	inlineFontPlugin,
} from './inline-font-plugin.ts';
export {
	type BundleOutput,
	type ErrorReporter,
	STUDIO_PROVIDED_IMPORTS,
	type StudioImportsPlugin,
	studioImportsPlugin,
	unprovidedImports,
} from './studio-imports-plugin.ts';
