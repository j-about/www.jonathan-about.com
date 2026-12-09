/**
 * Licences of the npm packages bundled into the client build.
 *
 * Vite's `build.license` option lists every npm package whose modules end up
 * in a chunk, with its name, version, licence identifier and the text of its
 * `LICENSE` file, in `.vite/licenses.json` (not served). The `licenses()`
 * plugin turns that list into `licenses.txt` at the root of the client build,
 * which the server serves at `/licenses.txt` like the other files of the
 * build. A package that publishes no licence file gets the text recorded in
 * `LICENSE_TEXTS`; the build fails when a bundled package has neither. The
 * modules of the workspace packages are not under `node_modules` and are not
 * listed: they are this repository's own code, under its MIT licence.
 *
 * Every chunk that bundles a module of an npm package starts with a legal
 * comment that points to that file (`output.postBanner`, added after
 * minification, which drops the packages' own `@license` comments).
 */

import type { Plugin } from 'vite';

/** File the `build.license` option writes, relative to the client build directory. */
export const LICENSE_METADATA_FILE_NAME = '.vite/licenses.json';

/** File name of the served licence file, relative to the client build directory. */
export const LICENSES_FILE_NAME = 'licenses.txt';

/** URL path the server serves the licence file at. */
export const LICENSES_PATH = `/${LICENSES_FILE_NAME}`;

/** Legal comment at the top of each chunk that bundles an npm package. */
export const LICENSES_BANNER = `/*! Licences of the bundled dependencies: ${LICENSES_PATH} */`;

const MIT_PERMISSION_NOTICE = `Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

/**
 * Licence texts of the bundled packages that publish no licence file, by
 * `name@version`: `@reach/observe-rect` (imported by the Visual Editing
 * library) states "MIT License / Copyright (c) 2018-present, Ryan Florence"
 * in the "Legal" section of its README.
 */
export const LICENSE_TEXTS: Readonly<Record<string, string>> = {
	'@reach/observe-rect@1.2.0': `MIT License\n\nCopyright (c) 2018-present, Ryan Florence\n\n${MIT_PERMISSION_NOTICE}`,
};

/** A package of the `build.license` list. */
export interface LicenseEntry {
	readonly name: string;
	readonly version: string;
	readonly identifier?: string;
	readonly text?: string;
}

/** The modules of a chunk, as Rolldown passes them to `output.postBanner`. */
export interface ChunkModules {
	readonly moduleIds: readonly string[];
}

const NPM_MODULE = /[\\/]node_modules[\\/]/;

/** Whether `moduleId` is a module of an npm package (virtual modules are not). */
export function isNpmModule(moduleId: string): boolean {
	return !moduleId.startsWith('\0') && NPM_MODULE.test(moduleId);
}

/** The banner of `chunk`: {@link LICENSES_BANNER} when it bundles an npm package, else nothing. */
export function licensesBanner(chunk: ChunkModules): string {
	return chunk.moduleIds.some(isNpmModule) ? LICENSES_BANNER : '';
}

function optionalString(record: Record<string, unknown>, key: string): string | undefined {
	const value = record[key];
	return typeof value === 'string' ? value : undefined;
}

/** The entries of the JSON that `build.license` writes; throws on any other shape. */
export function parseLicenseEntries(json: string): LicenseEntry[] {
	const value: unknown = JSON.parse(json);
	if (!Array.isArray(value)) {
		throw new Error('The licence metadata is not a list');
	}
	return value.map((item: unknown): LicenseEntry => {
		if (typeof item !== 'object' || item === null) {
			throw new Error('A licence metadata entry is not an object');
		}
		const record = Object.fromEntries(Object.entries(item));
		const name = optionalString(record, 'name');
		const version = optionalString(record, 'version');
		if (name === undefined || version === undefined) {
			throw new Error('A licence metadata entry has no name or version');
		}
		const identifier = optionalString(record, 'identifier');
		const text = optionalString(record, 'text');
		return {
			name,
			version,
			...(identifier === undefined ? {} : { identifier }),
			...(text === undefined ? {} : { text }),
		};
	});
}

/**
 * The served licence file: one section per package, with its licence text,
 * taken from {@link LICENSE_TEXTS} when the package publishes none. Throws
 * when a package has no text at all.
 */
export function licensesText(
	entries: readonly LicenseEntry[],
	texts: Readonly<Record<string, string>> = LICENSE_TEXTS,
): string {
	const sections = entries.map((entry) => {
		const key = `${entry.name}@${entry.version}`;
		const text = entry.text ?? texts[key];
		if (text === undefined) {
			throw new Error(
				`${key} is bundled into the client and publishes no licence file: record its licence text in LICENSE_TEXTS (vite-plugins/licenses.ts)`,
			);
		}
		const title = `${entry.name} ${entry.version}${entry.identifier === undefined ? '' : ` (${entry.identifier})`}`;
		return `${title}\n${'='.repeat(title.length)}\n\n${text.trim()}\n`;
	});
	return [
		'Licences of the npm packages bundled into the JavaScript of this website.\n',
		...sections,
	].join('\n');
}

/**
 * Client build plugin that writes {@link LICENSES_FILE_NAME} from the list
 * `build.license` wrote to {@link LICENSE_METADATA_FILE_NAME}, after Vite's
 * own `generateBundle` hooks.
 */
export function licenses(): Plugin {
	return {
		name: 'jonathan-about:licenses',
		apply: 'build',
		applyToEnvironment: (environment) => environment.config.consumer === 'client',
		generateBundle: {
			order: 'post',
			handler(_options, bundle) {
				const metadata = bundle[LICENSE_METADATA_FILE_NAME];
				if (metadata?.type !== 'asset' || typeof metadata.source !== 'string') {
					return this.error(
						`build.license must write its JSON list to ${LICENSE_METADATA_FILE_NAME} (vite.config.ts)`,
					);
				}
				this.emitFile({
					type: 'asset',
					fileName: LICENSES_FILE_NAME,
					source: licensesText(parseLicenseEntries(metadata.source)),
				});
			},
		},
	};
}
