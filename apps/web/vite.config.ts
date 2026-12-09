import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { LICENSE_METADATA_FILE_NAME, licenses, licensesBanner } from './vite-plugins/licenses.ts';
import { precompress } from './vite-plugins/precompress.ts';
import { serverOnlyGuard } from './vite-plugins/server-only.ts';

/**
 * `vite build` builds two environments, the client first:
 *
 * - client: `app/entry.client.tsx` and what it imports, hashed under
 *   `build/client/assets/`, with the manifest the server reads the
 *   document's scripts from (`build/client/.vite/manifest.json`), the
 *   licences of the npm packages it bundles (`build/client/licenses.txt`,
 *   `vite-plugins/licenses.ts`) and the precompressed variants of each text
 *   file;
 * - ssr: `server/app.ts`, the Express application that serves the client
 *   files and renders the documents, written to `build/server/index.js`. npm
 *   dependencies stay external and are installed as production
 *   dependencies; the workspace packages are TypeScript sources and are
 *   bundled.
 *
 * The client build fails on any import of server-only code, and on any
 * bundled npm package whose licence text it cannot find.
 */
export default defineConfig({
	build: {
		// Every asset is emitted as a file, served from the site's own origin:
		// the Content-Security-Policy's `img-src` has no `data:` source outside
		// preview mode, and the `data:` source of `font-src` is there for Tag
		// Manager's preview mode only (`app/server/csp.server.ts`).
		assetsInlineLimit: 0,
	},
	environments: {
		client: {
			build: {
				outDir: 'build/client',
				manifest: true,
				license: { fileName: LICENSE_METADATA_FILE_NAME },
				// three.js (`WebGLRenderer` and what it needs) makes one chunk of
				// about 525 kB, which only the intro loads, on demand.
				chunkSizeWarningLimit: 600,
				rolldownOptions: {
					input: './app/entry.client.tsx',
					output: {
						postBanner: licensesBanner,
						// The intro engine, imported on demand (`app/lib/intro-loader.ts`),
						// makes two chunks: `intro-<hash>.js` and `three-<hash>.js`, which
						// stays cached while the engine changes. Groups are matched in order
						// and take the modules their members import, so three.js comes
						// first.
						codeSplitting: {
							groups: [
								{ name: 'three', test: /[\\/]node_modules[\\/]three[\\/]/ },
								{ name: 'intro', test: /[\\/]packages[\\/]intro[\\/]src[\\/]/ },
							],
						},
					},
				},
			},
		},
		ssr: {
			build: {
				outDir: 'build/server',
				copyPublicDir: false,
				rolldownOptions: {
					input: { index: './server/app.ts' },
				},
			},
		},
	},
	ssr: {
		noExternal: [/^@jonathan-about\//],
	},
	builder: {
		async buildApp(builder) {
			for (const name of ['client', 'ssr']) {
				const environment = builder.environments[name];
				if (environment === undefined) {
					throw new Error(`Vite has no ${name} environment`);
				}
				await builder.build(environment);
			}
		},
	},
	plugins: [react(), serverOnlyGuard(), licenses(), precompress()],
});
