import { defineConfig } from 'vitest/config';

/**
 * Unit and component tests. They import the modules directly, without the
 * Vite plugins of the build; component tests choose the happy-dom environment
 * with a `@vitest-environment` comment, the others run in Node.
 */
export default defineConfig({
	test: {
		environment: 'node',
		include: ['test/**/*.test.ts', 'test/**/*.test.tsx'],
	},
});
