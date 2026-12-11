/**
 * Browser tests of the intro against the harness, Chromium only, one test
 * at a time (frame capture and frame timing need the whole machine): the
 * reference screenshots, the flash analysis, the frame-time and preparation
 * measurements (the CPU slowed through the Chrome DevTools Protocol), the
 * engine checks (sound cues, skip, hidden tab, the WebGL renderer, its
 * preparation and its context, Canvas 2D without WebGL or after a lost
 * context), and the name of the still version on the smallest screen, with
 * and without text spacing. Firefox and WebKit play the intro in the
 * website's browser tests (`apps/web/e2e/intro.spec.ts`), which run in all
 * six projects of the website, the Canvas 2D fallback without WebGL included.
 *
 * `CHROMIUM_EXECUTABLE_PATH` points at a Chromium build when the browsers of
 * this Playwright version are not installed. WebGL runs on SwiftShader in
 * headless mode, so frame times measure the CPU, not a GPU.
 */
import { defineConfig, devices } from '@playwright/test';
import { HARNESS_PORT } from './vite.config.ts';

const executablePath = process.env.CHROMIUM_EXECUTABLE_PATH;

export default defineConfig({
	testDir: './e2e',
	testMatch: '**/*.spec.ts',
	fullyParallel: false,
	workers: 1,
	retries: 0,
	timeout: 10 * 60_000,
	reporter: [['list']],
	use: {
		...devices['Desktop Chrome'],
		baseURL: `http://127.0.0.1:${HARNESS_PORT}`,
		viewport: { width: 1280, height: 720 },
		deviceScaleFactor: 1,
		launchOptions: {
			...(executablePath === undefined ? {} : { executablePath }),
			args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
		},
	},
	projects: [{ name: 'chromium' }],
	webServer: {
		command: 'node ./node_modules/vite/bin/vite.js',
		url: `http://127.0.0.1:${HARNESS_PORT}/`,
		reuseExistingServer: true,
		timeout: 60_000,
	},
});
