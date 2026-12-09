/**
 * Helpers for the page's audio and visibility.
 */

import type { Page } from '@playwright/test';

declare global {
	interface Window {
		/** Every AudioContext the page has created. */
		audioContexts?: AudioContext[];
	}
}

/** Records the audio contexts the page creates. */
export async function recordAudioContexts(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const contexts: AudioContext[] = [];
		window.audioContexts = contexts;
		const NativeAudioContext = window.AudioContext;
		window.AudioContext = class extends NativeAudioContext {
			constructor(options?: AudioContextOptions) {
				super(options);
				contexts.push(this);
			}
		};
	});
}

export async function audioStates(page: Page): Promise<readonly string[]> {
	return page.evaluate(() => (window.audioContexts ?? []).map((context) => context.state));
}

/** Makes the document report `hidden` and fires `visibilitychange`. */
export async function setHidden(page: Page, hidden: boolean): Promise<void> {
	await page.evaluate((value) => {
		Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
		Object.defineProperty(document, 'visibilityState', {
			configurable: true,
			get: () => (value ? 'hidden' : 'visible'),
		});
		document.dispatchEvent(new Event('visibilitychange'));
	}, hidden);
}
