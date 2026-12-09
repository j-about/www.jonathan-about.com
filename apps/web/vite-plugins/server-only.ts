/**
 * Vite plugin of the client environment that fails on any import of
 * server-only code: a module under `app/server/`, or any `*.server.*`
 * module. Such modules read secrets and talk to Directus; they must never
 * reach the browser. Type-only imports are erased before resolution and are
 * allowed.
 *
 * The build stops with the module and its importer; in development the
 * request of the importing module fails and Vite's overlay shows the error.
 */

import { isAbsolute, relative, resolve, sep } from 'node:path';
import type { Plugin } from 'vite';

/** Directory of the server-only modules, relative to the Vite root. */
export const SERVER_DIRECTORY = 'app/server';

const SERVER_MODULE = /\.server\.[cm]?[jt]sx?$/;

/** File path of a resolved module id: without query, hash or virtual-module prefix. */
function filePath(id: string): string {
	return id.replace(/^\0/, '').replace(/[?#].*$/, '');
}

/** Whether the resolved module `id` is server-only, for the Vite root `root`. */
export function isServerOnlyModule(id: string, root: string): boolean {
	const path = filePath(id);
	if (SERVER_MODULE.test(path)) {
		return true;
	}
	if (!isAbsolute(path)) {
		return false;
	}
	const fromServerDirectory = relative(resolve(root, SERVER_DIRECTORY), path);
	return (
		fromServerDirectory !== '' &&
		!fromServerDirectory.startsWith(`..${sep}`) &&
		fromServerDirectory !== '..' &&
		!isAbsolute(fromServerDirectory)
	);
}

export function serverOnlyGuard(): Plugin {
	return {
		name: 'jonathan-about:server-only-guard',
		enforce: 'pre',
		applyToEnvironment: (environment) => environment.config.consumer === 'client',
		async resolveId(source, importer, options) {
			const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
			if (resolved === null) {
				return null;
			}
			const { root } = this.environment.config;
			if (isServerOnlyModule(resolved.id, root)) {
				const module = relative(root, filePath(resolved.id));
				const by =
					importer === undefined ? 'as an entry' : `by ${relative(root, filePath(importer))}`;
				this.error(
					`${module} is server-only and cannot be part of the client build (imported ${by})`,
				);
			}
			return resolved;
		},
	};
}
