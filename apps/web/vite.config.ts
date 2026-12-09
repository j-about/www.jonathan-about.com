import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { precompress } from './vite-plugins/precompress.ts';
import { serverOnlyGuard } from './vite-plugins/server-only.ts';

/**
 * `vite build` builds two environments, the client first:
 *
 * - client: `app/entry.client.tsx` and what it imports, hashed under
 *   `build/client/assets/`, with the manifest the server reads the
 *   document's scripts from (`build/client/.vite/manifest.json`) and the
 *   precompressed variants of each text file;
 * - ssr: `server/app.ts`, the Express application that serves the client
 *   files and renders the documents, written to `build/server/index.js`. npm
 *   dependencies stay external and are installed as production
 *   dependencies; the workspace packages are TypeScript sources and are
 *   bundled.
 *
 * The client environment fails on any import of server-only code.
 */
export default defineConfig({
	build: {
		// Every asset is emitted as a file: the Content-Security-Policy allows
		// fonts and images from the site's own origin, not `data:` URLs.
		assetsInlineLimit: 0,
	},
	environments: {
		client: {
			build: {
				outDir: 'build/client',
				manifest: true,
				// three.js (`WebGLRenderer` and what it needs) makes one chunk of
				// about 525 kB, which only the intro loads, on demand.
				chunkSizeWarningLimit: 600,
				rolldownOptions: {
					input: './app/entry.client.tsx',
					output: {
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
	plugins: [react(), serverOnlyGuard(), precompress()],
});
