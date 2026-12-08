import { expect, type Page, test } from '@playwright/test';
import type { Rendering, RenderRequest } from '../harness/api.ts';
import {
	bandPower,
	peakDbfs,
	peakFrequency,
	powerSpectrum,
	rmsDbfs,
	totalPower,
} from './support/spectrum.ts';

const SAMPLE_RATE = 48000;
/** 2^17 samples: 2.73 s at 48 kHz, a resolution of 0.37 Hz per bin. */
const FFT_SIZE = 131072;
/** The hum attack (time constant 0.6 s) has settled to within 0.1 dB after 2.7 s. */
const HUM_STEADY_FROM_S = 2.7;

interface PageProblems {
	readonly errors: string[];
	readonly audioWarnings: string[];
}

function watchConsole(page: Page): PageProblems {
	const problems: PageProblems = { errors: [], audioWarnings: [] };
	page.on('console', (message) => {
		if (message.type() === 'error') {
			problems.errors.push(message.text());
		} else if (message.type() === 'warning' && /audio/i.test(message.text())) {
			problems.audioWarnings.push(message.text());
		}
	});
	page.on('pageerror', (error) => {
		problems.errors.push(error.message);
	});
	return problems;
}

async function openHarness(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => window.soundHarness !== undefined);
}

async function contextState(page: Page): Promise<string> {
	return page.evaluate(() => window.soundHarness?.contextState() ?? 'missing');
}

async function harnessErrors(page: Page): Promise<readonly string[]> {
	return page.evaluate(() => window.soundHarness?.errors() ?? ['the harness is missing']);
}

async function render(page: Page, request: RenderRequest): Promise<Rendering> {
	return page.evaluate(async (renderRequest) => {
		const harness = window.soundHarness;
		if (harness === undefined) {
			throw new Error('The harness is not loaded.');
		}
		return harness.render(renderRequest);
	}, request);
}

function report(line: string): void {
	process.stdout.write(`${test.info().project.name}: ${line}\n`);
}

test('creates no audio context before the first interaction', async ({ page }) => {
	const problems = watchConsole(page);
	await openHarness(page);
	await page.waitForTimeout(500);
	expect(await contextState(page)).toBe('none');
	expect(problems.audioWarnings).toEqual([]);
});

test('unlocks and plays every voice without console errors', async ({ page }) => {
	const problems = watchConsole(page);
	await openHarness(page);
	const button = (name: string) => page.getByRole('button', { name, exact: true });

	await button('Unlock audio').click();
	await expect.poll(() => contextState(page)).toBe('running');

	await button('Power on').click();
	await button('Start hum').click();
	await button('Crackle (hard cut)').click();
	await button('Crackle (dive)').click();
	await button('Tick').click();
	await button('Type a line').click();
	await expect(page.locator('#typed')).toHaveText(
		'Establishing a session with the remote terminal, please stand by.',
	);

	const sound = button('Sound');
	await expect(sound).toHaveAttribute('aria-pressed', 'true');
	await sound.click();
	await expect(sound).toHaveAttribute('aria-pressed', 'false');
	await expect.poll(() => contextState(page)).toBe('suspended');
	await sound.press('Enter');
	await expect(sound).toHaveAttribute('aria-pressed', 'true');
	await expect.poll(() => contextState(page)).toBe('running');

	const hidden = button('Simulate hidden tab');
	await hidden.click();
	await expect.poll(() => contextState(page)).toBe('suspended');
	await hidden.click();
	await expect.poll(() => contextState(page)).toBe('running');

	await button('Reduced motion').click();
	await button('Crackle (hard cut)').click();
	await button('Tick').click();
	await button('Power on').click();
	await button('Stop hum').click();
	await page.waitForTimeout(500);

	expect(await harnessErrors(page)).toEqual([]);
	expect(problems.errors).toEqual([]);
	expect(problems.audioWarnings).toEqual([]);
});

test('remembers the sound preference across visits', async ({ page }) => {
	await openHarness(page);
	const sound = page.getByRole('button', { name: 'Sound', exact: true });
	await sound.click();
	await expect(sound).toHaveAttribute('aria-pressed', 'false');
	expect(await page.evaluate(() => localStorage.getItem('ja:sound'))).toBe('off');
	await openHarness(page);
	await expect(sound).toHaveAttribute('aria-pressed', 'false');
	await sound.click();
	expect(await page.evaluate(() => localStorage.getItem('ja:sound'))).toBe('on');
});

test('renders a hum concentrated on 50 Hz and its harmonics, with nothing above 8 kHz', async ({
	page,
}) => {
	await openHarness(page);
	const rendering = await render(page, {
		voice: 'hum',
		seconds: HUM_STEADY_FROM_S + FFT_SIZE / SAMPLE_RATE + 0.1,
		sampleRate: SAMPLE_RATE,
		seed: 1,
	});
	const start = Math.round(HUM_STEADY_FROM_S * rendering.sampleRate);
	const steady = rendering.samples.slice(start, start + FFT_SIZE);
	expect(steady).toHaveLength(FFT_SIZE);

	const spectrum = powerSpectrum(steady, rendering.sampleRate);
	const total = totalPower(spectrum);
	const harmonics = [1, 2, 3, 4, 5, 6].reduce(
		(sum, harmonic) => sum + bandPower(spectrum, harmonic * 50 - 2, harmonic * 50 + 2),
		0,
	);
	const above8k = bandPower(spectrum, 8000, rendering.sampleRate / 2);
	const flyback = bandPower(spectrum, 15000, 16500);
	const level = rmsDbfs(steady);

	report(
		`hum RMS ${level.toFixed(2)} dBFS, peak ${peakDbfs(steady).toFixed(2)} dBFS, ` +
			`strongest bin ${peakFrequency(spectrum).toFixed(2)} Hz, ` +
			`harmonic share ${((harmonics / total) * 100).toFixed(4)} %, ` +
			`above 8 kHz ${(10 * Math.log10(above8k / total)).toFixed(1)} dB, ` +
			`15-16.5 kHz ${(10 * Math.log10(flyback / total)).toFixed(1)} dB`,
	);

	expect(Math.abs(peakFrequency(spectrum) - 50)).toBeLessThan(0.5);
	expect(harmonics / total).toBeGreaterThan(0.999);
	expect(bandPower(spectrum, 45, 55) / total).toBeGreaterThan(0.5);
	expect(above8k / total).toBeLessThan(1e-6);
	expect(flyback / total).toBeLessThan(1e-8);
	expect(level).toBeGreaterThan(-30.5);
	expect(level).toBeLessThan(-29.5);
});

test('passes signals below the limiter knee unchanged, from the first sample', async ({ page }) => {
	await openHarness(page);
	const rendering = await render(page, {
		voice: 'sine',
		seconds: 1,
		sampleRate: SAMPLE_RATE,
		seed: 1,
		frequencyHz: 1000,
		levelDbfs: -18,
	});
	const firstPeriods = rendering.samples.slice(0, SAMPLE_RATE / 100);
	const steady = rendering.samples.slice(SAMPLE_RATE / 2);
	const level = rmsDbfs(steady);
	report(
		`-18 dBFS sine through the master chain: first 10 ms peak ${peakDbfs(firstPeriods).toFixed(2)} dBFS, ` +
			`steady RMS ${level.toFixed(2)} dBFS`,
	);
	expect(peakDbfs(firstPeriods)).toBeCloseTo(-18, 1);
	expect(level).toBeCloseTo(-18 - 3.01, 1);
});

test('limits a signal far above full scale to -1 dBFS', async ({ page }) => {
	await openHarness(page);
	const rendering = await render(page, {
		voice: 'sine',
		seconds: 0.5,
		sampleRate: SAMPLE_RATE,
		seed: 1,
		frequencyHz: 220,
		levelDbfs: 12,
	});
	const peak = peakDbfs(rendering.samples);
	report(`+12 dBFS sine through the master chain: peak ${peak.toFixed(2)} dBFS`);
	expect(peak).toBeLessThanOrEqual(-1);
	expect(peak).toBeGreaterThan(-2);
});

test('plays the power-on thump at full level right away', async ({ page }) => {
	await openHarness(page);
	const rendering = await render(page, {
		voice: 'power-on',
		seconds: 0.2,
		sampleRate: SAMPLE_RATE,
		seed: 1,
	});
	const attack = rendering.samples.slice(0, Math.round(0.03 * SAMPLE_RATE));
	report(`power-on: peak of the first 30 ms ${peakDbfs(attack).toFixed(2)} dBFS`);
	expect(peakDbfs(attack)).toBeGreaterThan(-15);
	expect(peakDbfs(attack)).toBeLessThan(-13);
});

test('keeps every voice and their sum below the limiter knee', async ({ page }) => {
	await openHarness(page);
	for (const voice of ['power-on', 'crackle', 'ticks', 'mix'] as const) {
		const rendering = await render(page, { voice, seconds: 3, sampleRate: SAMPLE_RATE, seed: 3 });
		expect(rendering.samples.every(Number.isFinite)).toBe(true);
		const peak = peakDbfs(rendering.samples);
		report(
			`${voice}: peak ${peak.toFixed(2)} dBFS, RMS ${rmsDbfs(rendering.samples).toFixed(2)} dBFS`,
		);
		expect(peak).toBeGreaterThan(-60);
		expect(peak).toBeLessThan(-6);
	}
});
