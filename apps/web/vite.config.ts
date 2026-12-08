import { reactRouter } from '@react-router/dev/vite';
import { defineConfig } from 'vite';

/**
 * Client build: the React Router entry and route modules, hashed under
 * `build/client/assets/`. Server build: `server/app.ts`, the Express
 * application that serves the client files and renders the routes, written to
 * `build/server/index.js`. npm dependencies stay external to the server build
 * and are installed as production dependencies; the workspace packages are
 * TypeScript sources and are bundled.
 */
export default defineConfig({
	build: {
		// Every asset is emitted as a file: the Content-Security-Policy allows
		// fonts and images from the site's own origin, not `data:` URLs.
		assetsInlineLimit: 0,
	},
	environments: {
		ssr: {
			build: {
				rolldownOptions: {
					input: './server/app.ts',
				},
			},
		},
	},
	ssr: {
		noExternal: [/^@jonathan-about\//],
	},
	plugins: [reactRouter()],
});
