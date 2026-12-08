/**
 * Rollup plugin, for the `extension.config.js` of an extension, that fails
 * the build when the bundle imports a module the Studio does not provide.
 *
 * Rollup keeps an import it cannot resolve as an external import and only
 * warns. The Studio loads every app extension into one bundle in which only
 * the modules it shares with extensions resolve, so such an import would
 * break the extension at run time instead.
 */

/**
 * Modules the Directus 12.7.0 Studio provides to app extensions (a subset of
 * the shared dependencies of the Extensions SDK) that these extensions use.
 */
export const STUDIO_PROVIDED_IMPORTS: readonly string[] = [
	'@directus/extensions-sdk',
	'vue',
	'vue-i18n',
];

/** The part of a Rollup output chunk or asset the check reads. */
export interface BundleOutput {
	readonly type: 'chunk' | 'asset';
	readonly fileName: string;
	readonly imports?: readonly string[];
	readonly dynamicImports?: readonly string[];
}

/** The part of the Rollup plugin context the check uses. */
export interface ErrorReporter {
	error(message: string): never;
}

/** The Rollup plugin hooks this plugin implements. */
export interface StudioImportsPlugin {
	readonly name: string;
	generateBundle(
		this: ErrorReporter,
		options: unknown,
		bundle: Readonly<Record<string, BundleOutput>>,
	): void;
}

/** Imports of the bundle that are neither one of its own files nor one of `provided`. */
export function unprovidedImports(
	bundle: Readonly<Record<string, BundleOutput>>,
	provided: readonly string[],
): string[] {
	const files = new Set(Object.values(bundle).map((output) => output.fileName));
	const unprovided = new Set<string>();
	for (const output of Object.values(bundle)) {
		for (const specifier of [...(output.imports ?? []), ...(output.dynamicImports ?? [])]) {
			if (!files.has(specifier) && !provided.includes(specifier)) {
				unprovided.add(specifier);
			}
		}
	}
	return [...unprovided].sort();
}

export function studioImportsPlugin(
	provided: readonly string[] = STUDIO_PROVIDED_IMPORTS,
): StudioImportsPlugin {
	return {
		name: 'jonathan-about-studio-imports',
		generateBundle(_options, bundle) {
			const unprovided = unprovidedImports(bundle, provided);
			if (unprovided.length > 0) {
				this.error(
					`The bundle imports modules the Studio does not provide: ${unprovided.join(', ')}. Bundle them or add them to the dependencies they are resolved from.`,
				);
			}
		},
	};
}
