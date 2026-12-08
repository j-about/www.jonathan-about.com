import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

/** Development server of the manual harness page (harness/index.html). */
export default defineConfig({
	root: fileURLToPath(new URL('./harness', import.meta.url)),
	server: {
		host: '127.0.0.1',
		port: 4317,
		strictPort: true,
	},
});
