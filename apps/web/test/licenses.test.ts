import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	isNpmModule,
	LICENSE_METADATA_FILE_NAME,
	LICENSE_TEXTS,
	LICENSES_BANNER,
	LICENSES_FILE_NAME,
	licenses,
	licensesBanner,
	licensesText,
	parseLicenseEntries,
} from '../vite-plugins/licenses.ts';

type BuildOutput = Extract<Awaited<ReturnType<typeof build>>, { output: unknown }>['output'];
type OutputChunk = Extract<BuildOutput[number], { type: 'chunk' }>;
type OutputAsset = Extract<BuildOutput[number], { type: 'asset' }>;

const LICENSE_TEXT = `MIT License

Copyright (c) 2026 Example Authors

Permission is hereby granted, free of charge, to any person obtaining a copy of this software.`;

describe('licensesBanner', () => {
	it('points the chunks that bundle an npm package to the licence file', () => {
		expect(
			licensesBanner({ moduleIds: ['/repo/app/a.ts', '/repo/node_modules/react/index.js'] }),
		).toBe(LICENSES_BANNER);
		expect(LICENSES_BANNER).toBe('/*! Licences of the bundled dependencies: /licenses.txt */');
	});

	it('leaves the chunks of the site and the workspace packages without a banner', () => {
		expect(licensesBanner({ moduleIds: ['/repo/app/a.ts', '/repo/packages/intro/src/b.ts'] })).toBe(
			'',
		);
		expect(isNpmModule('\0rolldown/runtime.js')).toBe(false);
		expect(isNpmModule('\0vite/preload-helper.js')).toBe(false);
		expect(isNpmModule('C:\\repo\\node_modules\\three\\build\\three.module.js')).toBe(true);
	});
});

describe('licensesText', () => {
	it('gives each package a section with its licence text', () => {
		const text = licensesText([
			{ name: 'three', version: '0.187.0', identifier: 'MIT', text: LICENSE_TEXT },
			{ name: 'no-identifier', version: '1.0.0', text: 'Licence text' },
		]);
		expect(text).toContain(`three 0.187.0 (MIT)\n===================\n\n${LICENSE_TEXT}\n`);
		expect(text).toContain('no-identifier 1.0.0\n');
	});

	it('takes the recorded text of a package that publishes no licence file', () => {
		const text = licensesText([
			{ name: '@reach/observe-rect', version: '1.2.0', identifier: 'MIT' },
		]);
		expect(text).toContain('Copyright (c) 2018-present, Ryan Florence');
		expect(text).toContain('Permission is hereby granted');
		expect(LICENSE_TEXTS['@reach/observe-rect@1.2.0']).toBeDefined();
	});

	it('fails for a package without any licence text', () => {
		expect(() => licensesText([{ name: '@reach/observe-rect', version: '1.3.0' }])).toThrow(
			/@reach\/observe-rect@1\.3\.0 .* publishes no licence file/,
		);
	});
});

describe('parseLicenseEntries', () => {
	it('reads the list that build.license writes and refuses any other shape', () => {
		expect(
			parseLicenseEntries('[{"name":"a","version":"1.0.0","identifier":"MIT","text":"T"}]'),
		).toEqual([{ name: 'a', version: '1.0.0', identifier: 'MIT', text: 'T' }]);
		expect(parseLicenseEntries('[{"name":"a","version":"1.0.0"}]')).toEqual([
			{ name: 'a', version: '1.0.0' },
		]);
		expect(() => parseLicenseEntries('{}')).toThrow();
		expect(() => parseLicenseEntries('[{"name":"a"}]')).toThrow();
		expect(() => parseLicenseEntries('[1]')).toThrow();
	});
});

describe('the client build options', () => {
	let root = '';
	let output: BuildOutput[number][] = [];

	beforeAll(async () => {
		root = await mkdtemp(join(tmpdir(), 'licenses-'));
		const dependency = join(root, 'node_modules', 'example-dependency');
		await mkdir(dependency, { recursive: true });
		await mkdir(join(root, 'app'));
		await writeFile(
			join(dependency, 'package.json'),
			JSON.stringify({
				name: 'example-dependency',
				version: '1.2.3',
				license: 'MIT',
				type: 'module',
				exports: './index.js',
			}),
		);
		await writeFile(join(dependency, 'LICENSE'), LICENSE_TEXT);
		await writeFile(
			join(dependency, 'index.js'),
			'/** @license example-dependency */\nexport const greet = (name) => "hello " + name;\n',
		);
		await writeFile(join(root, 'app', 'own.ts'), 'export const own = (n: number) => n * 2;\n');
		await writeFile(
			join(root, 'app', 'entry.ts'),
			'import { greet } from "example-dependency";\nconsole.log(greet("x"));\nimport("./own.ts").then((m) => console.log(m.own(2)));\n',
		);
		const result = await build({
			root,
			configFile: false,
			logLevel: 'silent',
			plugins: [licenses()],
			build: {
				write: false,
				license: { fileName: LICENSE_METADATA_FILE_NAME },
				rolldownOptions: {
					input: join(root, 'app', 'entry.ts'),
					output: { postBanner: licensesBanner },
				},
			},
		});
		if (Array.isArray(result) || !('output' in result)) {
			throw new Error('Expected the output of one build');
		}
		output = [...result.output];
	});

	afterAll(async () => {
		await rm(root, { recursive: true, force: true });
	});

	function chunk(name: string): OutputChunk {
		const found = output.find(
			(file): file is OutputChunk => file.type === 'chunk' && file.name === name,
		);
		if (found === undefined) {
			throw new Error(`No chunk ${name}`);
		}
		return found;
	}

	it('write the name, version, licence and licence text of each bundled npm package', () => {
		const file = output.find(
			(item): item is OutputAsset => item.type === 'asset' && item.fileName === LICENSES_FILE_NAME,
		);
		const text = typeof file?.source === 'string' ? file.source : '';
		expect(text).toContain('example-dependency 1.2.3 (MIT)\n');
		expect(text).toContain('Copyright (c) 2026 Example Authors');
	});

	it('start every minified chunk that bundles an npm package with the banner', () => {
		expect(chunk('entry').code).toContain(`${LICENSES_BANNER}\n`);
		expect(chunk('entry').code).not.toContain('@license example-dependency');
		expect(chunk('own').code).not.toContain(LICENSES_BANNER);
	});
});
