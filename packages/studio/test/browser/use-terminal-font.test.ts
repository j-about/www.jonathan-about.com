import { afterEach, describe, expect, it } from 'vitest';
import { h, nextTick } from 'vue';
import { type FakeFontLoading, installFakeFontLoading } from '../../src/testing.ts';
import { useTerminalFont } from '../../src/use-terminal-font.ts';
import { type MountedApp, mountSetup } from './mount.ts';

let fontLoading: FakeFontLoading | undefined;
let view: MountedApp | undefined;

afterEach(() => {
	view?.unmount();
	fontLoading?.restore();
	view = undefined;
	fontLoading = undefined;
});

function mountFontState(): MountedApp {
	return mountSetup(() => {
		const state = useTerminalFont();
		return () => h('p', state.value);
	});
}

async function settle(): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, 0));
	await nextTick();
}

describe('useTerminalFont', () => {
	it('is loading until the face is registered, then ready', async () => {
		fontLoading = installFakeFontLoading();
		view = mountFontState();
		expect(view.element.textContent).toBe('loading');
		await settle();
		expect(view.element.textContent).toBe('ready');
		expect(fontLoading.faces.map((face) => face.family)).toEqual(['Courier Prime']);
	});

	it('reports a failure when the Font Loading API is missing', async () => {
		view = mountFontState();
		await settle();
		expect(view.element.textContent).toBe('failed');
	});
});
