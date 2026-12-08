import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		projects: [
			{
				test: {
					name: 'browser-apis',
					environment: 'happy-dom',
					include: ['test/browser/**/*.test.ts'],
				},
			},
			{
				test: {
					name: 'node',
					environment: 'node',
					include: ['test/node/**/*.test.ts'],
				},
			},
		],
	},
});
