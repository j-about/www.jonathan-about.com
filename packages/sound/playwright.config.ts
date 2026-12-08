import { defineConfig, devices } from '@playwright/test';

/**
 * Browser tests of the harness page. The harness dev server is started with
 * Node directly so that the same command works on a host with pnpm and in the
 * Playwright container image. CHROMIUM_EXECUTABLE_PATH selects a Chromium
 * binary other than the one bundled with Playwright.
 */
const port = 4317;
const chromiumExecutablePath = process.env.CHROMIUM_EXECUTABLE_PATH;

export default defineConfig({
	testDir: './e2e',
	testMatch: '**/*.spec.ts',
	fullyParallel: false,
	workers: 1,
	forbidOnly: process.env.CI !== undefined,
	reporter: 'list',
	timeout: 60_000,
	outputDir: './test-results',
	use: {
		baseURL: `http://127.0.0.1:${port}`,
	},
	webServer: {
		command: `node ./node_modules/vite/bin/vite.js --port ${port} --strictPort`,
		url: `http://127.0.0.1:${port}`,
		reuseExistingServer: false,
		timeout: 60_000,
	},
	projects: [
		{
			name: 'chromium',
			use: {
				...devices['Desktop Chrome'],
				...(chromiumExecutablePath === undefined
					? {}
					: { launchOptions: { executablePath: chromiumExecutablePath } }),
			},
		},
		{ name: 'firefox', use: { ...devices['Desktop Firefox'] } },
		{ name: 'webkit', use: { ...devices['Desktop Safari'] } },
	],
});
