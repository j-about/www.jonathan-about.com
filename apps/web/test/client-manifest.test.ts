import { describe, expect, it } from 'vitest';
import {
	CLIENT_ENTRY,
	documentScripts,
	INTRO_ENTRY,
	parseClientManifest,
} from '../app/server/client-manifest.server.ts';

/** The manifest of a client build whose entry imports the intro engine on demand. */
const MANIFEST = {
	[CLIENT_ENTRY]: {
		file: 'assets/entry.client-a1.js',
		isEntry: true,
		imports: ['_shared-b2.js'],
		dynamicImports: [INTRO_ENTRY, '../../node_modules/editor/index.js'],
	},
	'_shared-b2.js': { file: 'assets/shared-b2.js' },
	[INTRO_ENTRY]: {
		file: 'assets/intro-c3.js',
		isDynamicEntry: true,
		imports: ['_three-d4.js'],
	},
	'_three-d4.js': { file: 'assets/three-d4.js' },
	'../../node_modules/editor/index.js': { file: 'assets/editor-e5.js', isDynamicEntry: true },
};

describe('documentScripts', () => {
	it('bootstraps the entry, preloads its static imports and names the intro modules', () => {
		expect(documentScripts(parseClientManifest(MANIFEST))).toEqual({
			bootstrapModules: ['/assets/entry.client-a1.js'],
			modulePreloads: ['/assets/shared-b2.js'],
			introModules: ['/assets/intro-c3.js', '/assets/three-d4.js'],
		});
	});

	it('names no intro modules when the entry does not import the engine', () => {
		const { [INTRO_ENTRY]: _intro, '_three-d4.js': _three, ...rest } = MANIFEST;
		const manifest = parseClientManifest({
			...rest,
			[CLIENT_ENTRY]: { ...MANIFEST[CLIENT_ENTRY], dynamicImports: [] },
		});
		expect(documentScripts(manifest).introModules).toEqual([]);
	});
});
