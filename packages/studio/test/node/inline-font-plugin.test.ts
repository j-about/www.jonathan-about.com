import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
	InlineFontError,
	inlineFontModule,
	inlineFontPlugin,
} from '../../src/rollup/inline-font-plugin.ts';

const importer = fileURLToPath(new URL('../../src/terminal-font.ts', import.meta.url));
const fontSpecifier = '@jonathan-about/fonts/files/terminal-courier-prime-400.woff2';
const fontPath = createRequire(importer).resolve(fontSpecifier);

/** The data URL a module produced by the plugin exports. */
function exportedDataUrl(source: string): string {
	const match = /^export default ("[^"]*");\n$/.exec(source);
	const literal = match?.[1];
	if (literal === undefined) {
		throw new Error(`Unexpected module source: ${source.slice(0, 80)}`);
	}
	const value: unknown = JSON.parse(literal);
	if (typeof value !== 'string') {
		throw new Error('The module does not export a string.');
	}
	return value;
}

describe('inlineFontPlugin', () => {
	const plugin = inlineFontPlugin();

	it('resolves an inlined font from the importing module', () => {
		expect(plugin.resolveId(`${fontSpecifier}?inline`, importer)).toBe(`${fontPath}?inline`);
	});

	it('leaves other imports to the other plugins', () => {
		expect(plugin.resolveId(fontSpecifier, importer)).toBeNull();
		expect(plugin.resolveId('./style.css?inline', importer)).toBeNull();
		expect(plugin.resolveId(`${fontSpecifier}?inline`, undefined)).toBeNull();
		expect(plugin.load(fontPath)).toBeNull();
		expect(plugin.load('/project/style.css?inline')).toBeNull();
	});

	it('names the font it cannot resolve', () => {
		expect(() =>
			plugin.resolveId('@jonathan-about/fonts/files/missing.woff2?inline', importer),
		).toThrow(InlineFontError);
	});

	it('loads the font as a module exporting its bytes as a data URL', () => {
		const source = plugin.load(`${fontPath}?inline`);
		expect(source).not.toBeNull();
		const dataUrl = exportedDataUrl(source ?? '');
		expect(dataUrl.startsWith('data:font/woff2;base64,')).toBe(true);
		const bytes = Buffer.from(dataUrl.slice('data:font/woff2;base64,'.length), 'base64');
		expect(bytes.equals(readFileSync(fontPath))).toBe(true);
	});
});

describe('inlineFontModule', () => {
	it('refuses a file that is not a font it knows', () => {
		expect(() => inlineFontModule(importer)).toThrow(InlineFontError);
	});
});
