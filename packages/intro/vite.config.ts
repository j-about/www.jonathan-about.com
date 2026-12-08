/**
 * Development server of the intro harness only: the package ships its
 * TypeScript sources and the website bundles them, so nothing here is part
 * of a production build.
 */
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export const HARNESS_PORT = 4318;

export default defineConfig({
	root: fileURLToPath(new URL('./harness', import.meta.url)),
	clearScreen: false,
	server: {
		host: '127.0.0.1',
		port: HARNESS_PORT,
		strictPort: true,
	},
});
