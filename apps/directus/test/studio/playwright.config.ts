import { defineConfig, devices } from '@playwright/test';

/**
 * Browser tests of the Studio extensions against a running Directus (the
 * Compose stack). STUDIO_URL is the Directus URL, ADMIN_EMAIL and
 * ADMIN_PASSWORD the administrator account; CHROMIUM_EXECUTABLE_PATH selects
 * a Chromium binary other than the one bundled with Playwright.
 */
const chromiumExecutablePath = process.env.CHROMIUM_EXECUTABLE_PATH;

export default defineConfig({
	testDir: '.',
	testMatch: '**/*.spec.ts',
	fullyParallel: false,
	workers: 1,
	forbidOnly: process.env.CI !== undefined,
	reporter: 'list',
	timeout: 120_000,
	outputDir: './test-results',
	use: {
		baseURL: process.env.STUDIO_URL ?? 'http://localhost:8055',
		viewport: { width: 1440, height: 900 },
		deviceScaleFactor: 1,
		locale: 'en-US',
	},
	projects: [
		{
			name: 'chromium',
			use: {
				...devices['Desktop Chrome'],
				viewport: { width: 1440, height: 900 },
				deviceScaleFactor: 1,
				...(chromiumExecutablePath === undefined
					? {}
					: { launchOptions: { executablePath: chromiumExecutablePath } }),
			},
		},
	],
});
