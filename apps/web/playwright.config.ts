import { defineConfig, devices, type Project } from '@playwright/test';
import { stackEnvironment } from './e2e/support/stack.ts';

/**
 * Browser tests of the website against the Compose stack (`compose.yaml`),
 * which must be running: `docker compose up -d` with the stack's `.env`
 * (see `e2e/support/stack.ts` for `E2E_ENV_FILE`, `E2E_COMPOSE_PROJECT` and
 * `E2E_COMPOSE_FILE`).
 *
 * - `setup` waits until the website and Directus are ready.
 * - Six browser projects run the functional tests: Chromium, Firefox and
 *   WebKit, each on a desktop (1280x800) and on a phone (Pixel 7 for
 *   Chromium and Firefox, iPhone 15 for WebKit). Firefox has no mobile mode,
 *   so its phone project has the Pixel 7's viewport, scale and touch screen
 *   only. E2E_BROWSERS (comma-separated project names) limits the browser
 *   projects to those installed, for example `chromium,chromium-mobile` on
 *   a host with Chromium only. CHROMIUM_EXECUTABLE_PATH selects a Chromium
 *   binary other than the one bundled with Playwright. `e2e/container.sh`
 *   runs the Firefox and WebKit projects in the Playwright image.
 * - `screenshots` captures every page in Chromium for review
 *   (`E2E_SCREENSHOT_DIR`, default `test-results/screenshots`).
 * - `stack` runs last, in Chromium only, after the selected browser projects:
 *   it stops and restarts containers to test the cache while Directus is
 *   down, so nothing else may run then, and finally checks everything both
 *   containers have logged since they started.
 */

const chromiumExecutablePath = process.env.CHROMIUM_EXECUTABLE_PATH;
const chromiumLaunch =
	chromiumExecutablePath === undefined
		? {}
		: { launchOptions: { executablePath: chromiumExecutablePath } };

const DESKTOP_VIEWPORT = { width: 1280, height: 800 };
const pixel = devices['Pixel 7'];

const CHROMIUM: Project = {
	name: 'chromium',
	use: { ...devices['Desktop Chrome'], viewport: DESKTOP_VIEWPORT, ...chromiumLaunch },
};

const BROWSERS: readonly Project[] = [
	CHROMIUM,
	{
		name: 'chromium-mobile',
		use: { ...pixel, ...chromiumLaunch },
	},
	{
		name: 'firefox',
		use: { ...devices['Desktop Firefox'], viewport: DESKTOP_VIEWPORT },
	},
	{
		name: 'firefox-mobile',
		use: {
			...devices['Desktop Firefox'],
			viewport: pixel.viewport,
			deviceScaleFactor: pixel.deviceScaleFactor,
			hasTouch: true,
		},
	},
	{
		name: 'webkit',
		use: { ...devices['Desktop Safari'], viewport: DESKTOP_VIEWPORT },
	},
	{
		name: 'webkit-mobile',
		use: { ...devices['iPhone 15'] },
	},
];

/** Browser projects to run: all, or those named in E2E_BROWSERS (comma-separated). */
function selectedBrowsers(): readonly Project[] {
	const names = process.env.E2E_BROWSERS?.split(',').map((name) => name.trim());
	if (names === undefined || names.length === 0 || names[0] === '') {
		return BROWSERS;
	}
	const unknown = names.filter((name) => !BROWSERS.some((browser) => browser.name === name));
	if (unknown.length > 0) {
		throw new Error(`E2E_BROWSERS names unknown projects: ${unknown.join(', ')}`);
	}
	return BROWSERS.filter((browser) => names.includes(browser.name ?? ''));
}

const browsers = selectedBrowsers();

const STACK_TESTS = /stack\/.*\.spec\.ts$/;
const SCREENSHOT_TESTS = /screenshots\.spec\.ts$/;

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
		...browsers.map((browser) => ({
			...browser,
			testMatch: /\.spec\.ts$/,
			testIgnore: [STACK_TESTS, SCREENSHOT_TESTS],
			dependencies: ['setup'],
		})),
		{
			...CHROMIUM,
			name: 'screenshots',
			testMatch: SCREENSHOT_TESTS,
			dependencies: ['setup'],
		},
		{
			...CHROMIUM,
			name: 'stack',
			testMatch: STACK_TESTS,
			dependencies: browsers.map((browser) => browser.name ?? ''),
			timeout: 600_000,
		},
	],
});
