import { defineConfig, devices, type Project } from '@playwright/test';
import { stackEnvironment } from './e2e/support/stack.ts';

/**
 * Browser tests of the website against the Compose stack (`compose.yaml`),
 * which must be running: `docker compose up -d` with the stack's `.env`
 * (see `e2e/support/stack.ts` for `E2E_ENV_FILE` and `E2E_COMPOSE_PROJECT`).
 *
 * - `setup` waits until the website and Directus are ready.
 * - One project per browser runs the page and HTTP tests. Each browser is an
 *   entry of `BROWSERS`; CHROMIUM_EXECUTABLE_PATH selects a Chromium binary
 *   other than the one bundled with Playwright.
 * - `stack` runs last, in Chromium only: it stops and restarts containers to
 *   test the cache while Directus is down, so nothing else may run then.
 */

const chromiumExecutablePath = process.env.CHROMIUM_EXECUTABLE_PATH;

const BROWSERS: readonly Project[] = [
	{
		name: 'chromium',
		use: {
			...devices['Desktop Chrome'],
			...(chromiumExecutablePath === undefined
				? {}
				: { launchOptions: { executablePath: chromiumExecutablePath } }),
		},
	},
];

const STACK_TESTS = /stack\/.*\.spec\.ts$/;

export default defineConfig({
	testDir: './e2e',
	fullyParallel: false,
	workers: 1,
	forbidOnly: process.env.CI !== undefined,
	reporter: 'list',
	timeout: 60_000,
	expect: { timeout: 10_000 },
	outputDir: './test-results',
	use: {
		baseURL: stackEnvironment().webUrl,
		trace: 'retain-on-failure',
	},
	projects: [
		{ name: 'setup', testMatch: /stack\.setup\.ts$/ },
		...BROWSERS.map((browser) => ({
			...browser,
			testMatch: /\.spec\.ts$/,
			testIgnore: STACK_TESTS,
			dependencies: ['setup'],
		})),
		{
			...BROWSERS[0],
			name: 'stack',
			testMatch: STACK_TESTS,
			dependencies: BROWSERS.map((browser) => browser.name ?? ''),
			timeout: 600_000,
		},
	],
});
