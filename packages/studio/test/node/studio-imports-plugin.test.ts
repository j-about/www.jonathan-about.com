import { describe, expect, it } from 'vitest';
import {
	type BundleOutput,
	type ErrorReporter,
	studioImportsPlugin,
	unprovidedImports,
} from '../../src/rollup/studio-imports-plugin.ts';

const reporter: ErrorReporter = {
	error(message) {
		throw new Error(message);
	},
};

function chunk(fileName: string, imports: string[], dynamicImports: string[] = []): BundleOutput {
	return { type: 'chunk', fileName, imports, dynamicImports };
}

describe('unprovidedImports', () => {
	it('accepts the modules the Studio provides and the files of the bundle', () => {
		const bundle = {
			'index.js': chunk('index.js', ['vue', 'vue-i18n', '@directus/extensions-sdk', 'shared.js']),
			'shared.js': chunk('shared.js', ['vue']),
			'logo.svg': { type: 'asset', fileName: 'logo.svg' },
		} satisfies Record<string, BundleOutput>;
		expect(unprovidedImports(bundle, ['@directus/extensions-sdk', 'vue', 'vue-i18n'])).toEqual([]);
	});

	it('lists every other import once, dynamic imports included', () => {
		const bundle = {
			'index.js': chunk('index.js', ['vue', '@jonathan-about/fonts'], ['@jonathan-about/fonts']),
			'other.js': chunk('other.js', ['@jonathan-about/shared/terminal']),
		};
		expect(unprovidedImports(bundle, ['vue'])).toEqual([
			'@jonathan-about/fonts',
			'@jonathan-about/shared/terminal',
		]);
	});
});

describe('studioImportsPlugin', () => {
	it('fails the build on an import the Studio does not provide', () => {
		const plugin = studioImportsPlugin();
		const bundle = { 'index.js': chunk('index.js', ['vue', '@jonathan-about/fonts']) };
		expect(() => plugin.generateBundle.call(reporter, {}, bundle)).toThrow(
			'The bundle imports modules the Studio does not provide: @jonathan-about/fonts.',
		);
	});

	it('lets a bundle importing only Studio modules through', () => {
		const plugin = studioImportsPlugin();
		const bundle = { 'index.js': chunk('index.js', ['vue', '@directus/extensions-sdk']) };
		expect(() => plugin.generateBundle.call(reporter, {}, bundle)).not.toThrow();
	});
});
