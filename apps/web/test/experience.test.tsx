// @vitest-environment happy-dom

import type { IntroContent, IntroController, IntroOptions } from '@jonathan-about/intro';
import { SEED_CONTENT } from '@jonathan-about/intro/fixtures/seed-content';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { UnavailableOutput } from '../app/components/Outputs.tsx';
import { TerminalFrame, TerminalPage } from '../app/components/Terminal.tsx';
import { ExperienceProvider } from '../app/lib/experience.tsx';
import { GATE_ATTRIBUTE, gateSoundAction } from '../app/lib/gate.ts';
import type { IntroModule, LoadableFace } from '../app/lib/intro-host.ts';
import { soundController } from '../app/lib/sound.ts';
import { STATIC_LABELS } from '../app/lib/static-labels.ts';
import { LABELS, PAGES } from './fixtures.ts';

/** The engine the website loads, replaced by one that records its runs. */
const engine = vi.hoisted(() => {
	const started: IntroOptions[] = [];
	const loads = { count: 0 };
	return { started, loads };
});

vi.mock('../app/lib/intro-loader.ts', () => ({
	INTRO_LOADER: async (): Promise<IntroModule> => {
		engine.loads.count += 1;
		return {
			startIntro(options: IntroOptions): IntroController {
				engine.started.push(options);
				return { skip: () => options.onComplete(), destroy: () => {}, renderer: 'canvas2d' };
			},
		};
	},
}));

const SITE_NAME = 'Jane Doe';

/** A face of the page's font set that counts its loads. */
interface RecordedFace extends LoadableFace {
	status: FontFaceLoadStatus;
	loads: number;
}

function recordedFace(family: string): RecordedFace {
	const face: RecordedFace = {
		family,
		status: 'unloaded',
		loads: 0,
		load: () => {
			face.loads += 1;
			face.status = 'loaded';
			return Promise.resolve(face);
		},
	};
	return face;
}

/**
 * Gives the document a font set, which happy-dom does not have, holding the
 * faces of `fonts.css`; resolves with them.
 */
function installFontSet(): RecordedFace[] {
	const faces = ['Courier Prime', 'BIZ UDGothic', 'Kosugi Maru'].map(recordedFace);
	const fontSet = Object.assign(new EventTarget(), {
		[Symbol.iterator]: () => faces[Symbol.iterator](),
	});
	Object.defineProperty(document, 'fonts', { configurable: true, value: fontSet });
	return faces;
}

beforeEach(() => {
	document.title = 'skills | Jane Doe';
	// What the inline script of <head> does on a first visit.
	document.documentElement.setAttribute(GATE_ATTRIBUTE, '');
});

afterEach(() => {
	cleanup();
	document.documentElement.removeAttribute(GATE_ATTRIBUTE);
	Reflect.deleteProperty(document, 'fonts');
});

function site(intro: IntroContent | null): ReactElement {
	return (
		<MemoryRouter initialEntries={['/skills']}>
			<ExperienceProvider
				showGate
				intro={intro}
				introModules={['/assets/intro.js', '/assets/three.js']}
				labels={LABELS}
				name={SITE_NAME}
			>
				<TerminalFrame chrome={{ labels: LABELS, pages: PAGES, tracking: null }} commands={null}>
					<TerminalPage command="cd skills">
						<p data-block="">output</p>
					</TerminalPage>
				</TerminalFrame>
			</ExperienceProvider>
		</MemoryRouter>
	);
}

function renderSite(intro: IntroContent | null): void {
	render(site(intro));
}

/**
 * Renders the site on the server, then hydrates it as the browser does, once
 * `beforeHydration` has run on the server's markup, as the inline script and
 * the visitor do before the application runs.
 */
function hydrateSite(intro: IntroContent | null, beforeHydration: () => void): void {
	const container = document.createElement('div');
	container.innerHTML = renderToString(site(intro));
	document.body.append(container);
	beforeHydration();
	render(site(intro), { container, hydrate: true });
}

function gate(): HTMLElement | null {
	return screen.queryByRole('region', { name: SITE_NAME });
}

function announcer(): Element | null {
	return document.querySelector('[data-announcer]');
}

/** Waits for the timers and idle callbacks already due. */
async function settle(): Promise<void> {
	await act(async () => {
		await new Promise((resolve) => setTimeout(resolve, 20));
	});
}

async function expectPageRevealed(): Promise<void> {
	expect(gate()).toBeNull();
	expect(document.documentElement.hasAttribute(GATE_ATTRIBUTE)).toBe(false);
	expect(document.activeElement).toBe(screen.getByRole('main'));
	await waitFor(() => expect(announcer()?.textContent).toBe(document.title));
}

describe('ExperienceProvider without intro content', () => {
	it('loads no engine, and connect shows the page at once', async () => {
		renderSite(null);
		const connect = within(gate() ?? document.body).getByRole('button', {
			name: LABELS.gateConnect,
		});
		await settle();
		expect(engine.loads.count).toBe(0);
		fireEvent.click(connect);
		await expectPageRevealed();
		await settle();
		expect(engine.loads.count).toBe(0);
		expect(engine.started).toHaveLength(0);
	});

	it('disables the replay button, and the replay command prints ui_replay_unavailable', async () => {
		renderSite(null);
		fireEvent.keyDown(document.body, { key: 'Escape' });
		await expectPageRevealed();
		const replay = within(screen.getByRole('contentinfo')).getByRole('button', {
			name: LABELS.replay,
		});
		expect(replay.getAttribute('aria-disabled')).toBe('true');
		fireEvent.click(replay);
		expect(gate()).toBeNull();
		const input = screen.getByRole('textbox', { name: LABELS.commandPlaceholder });
		fireEvent.change(input, { target: { value: 'replay' } });
		fireEvent.submit(input);
		expect(screen.getByRole('log').textContent).toContain(`replay: ${LABELS.replayUnavailable}`);
		expect(gate()).toBeNull();
		expect(engine.loads.count).toBe(0);
	});

	it('shows the sound state with the labels of site settings, in the status bar and the log', async () => {
		renderSite(null);
		fireEvent.keyDown(document.body, { key: 'Escape' });
		await expectPageRevealed();
		const toggle = within(screen.getByRole('contentinfo')).getByRole('button', {
			name: LABELS.sound,
		});
		const pressed = toggle.getAttribute('aria-pressed') === 'true';
		const state = (on: boolean): string => (on ? LABELS.soundOn : LABELS.soundOff);
		expect(toggle.textContent).toBe(`[ ${LABELS.sound}: ${state(pressed)} ]`);
		const input = screen.getByRole('textbox', { name: LABELS.commandPlaceholder });
		fireEvent.change(input, { target: { value: 'sound' } });
		fireEvent.submit(input);
		expect(screen.getByRole('log').textContent).toContain(`${LABELS.sound}: ${state(!pressed)}`);
		expect(toggle.getAttribute('aria-pressed')).toBe(String(!pressed));
		expect(toggle.textContent).toBe(`[ ${LABELS.sound}: ${state(!pressed)} ]`);
	});
});

describe('ExperienceProvider without content', () => {
	it('shows the sound toggle in the status bar, so the hum it requests can be stopped', async () => {
		render(
			<MemoryRouter initialEntries={['/skills']}>
				<ExperienceProvider showGate={false} intro={null} introModules={[]} labels={null} name="">
					<TerminalFrame chrome={null} commands={null}>
						<TerminalPage command="">
							<UnavailableOutput />
						</TerminalPage>
					</TerminalFrame>
				</ExperienceProvider>
			</MemoryRouter>,
		);
		await settle();
		const toggle = within(screen.getByRole('contentinfo')).getByRole('button', {
			name: STATIC_LABELS.sound,
		});
		const pressed = toggle.getAttribute('aria-pressed');
		expect(pressed === 'true' || pressed === 'false').toBe(true);
		fireEvent.click(toggle);
		expect(toggle.getAttribute('aria-pressed')).toBe(pressed === 'true' ? 'false' : 'true');
	});
});

describe('ExperienceProvider with intro content', () => {
	it('ignores the repeats of a key held down from connect, so Skip intro is not pressed', async () => {
		renderSite(SEED_CONTENT);
		fireEvent.keyDown(document.body, { key: 'Enter' });
		const skip = within(gate() ?? document.body).getByRole('button', { name: LABELS.skipIntro });
		expect(document.activeElement).toBe(skip);
		expect(document.documentElement.hasAttribute(GATE_ATTRIBUTE)).toBe(true);
		for (const key of ['Enter', ' ']) {
			expect(fireEvent.keyDown(skip, { key, repeat: true }), `repeated ${key}`).toBe(false);
		}
		expect(fireEvent.keyDown(skip, { key: 'Enter' }), 'a new press of Enter').toBe(true);
		expect(gate()).not.toBeNull();
		fireEvent.keyDown(skip, { key: 'Escape' });
		await expectPageRevealed();
	});

	it('loads the faces of the intro, not the terminal face, once the intro starts', async () => {
		const fontFaces = installFontSet();
		renderSite(SEED_CONTENT);
		fireEvent.keyDown(document.body, { key: 'Enter' });
		expect(fontFaces.map((face) => [face.family, face.loads])).toEqual([
			['Courier Prime', 0],
			['BIZ UDGothic', 1],
			['Kosugi Maru', 1],
		]);
		const skip = within(gate() ?? document.body).getByRole('button', { name: LABELS.skipIntro });
		fireEvent.keyDown(skip, { key: 'Escape' });
		await expectPageRevealed();
	});
});

describe('ExperienceProvider taking the gate over from the inline script', () => {
	afterEach(() => {
		Reflect.deleteProperty(window, 'jaGate');
		soundController().setEnabled(true);
	});

	it('applies the last sound choice, then the last connect or skip, recorded before hydration', async () => {
		soundController().setEnabled(true);
		const started = engine.started.length;
		window.jaGate = {
			actions: [gateSoundAction(true), 'skip', 'connect', gateSoundAction(false), 'sound-off'],
			ready: false,
			failed: false,
		};
		renderSite(SEED_CONTENT);
		expect(window.jaGate).toEqual({ actions: [], ready: true, failed: false });
		expect(soundController().isEnabled()).toBe(false);
		const skip = within(gate() ?? document.body).getByRole('button', { name: LABELS.skipIntro });
		expect(document.activeElement).toBe(skip);
		const toggle = within(gate() ?? document.body).getByRole('button', { name: LABELS.sound });
		expect(toggle.getAttribute('aria-pressed')).toBe('false');
		expect(toggle.getAttribute('data-gate-action')).toBe(gateSoundAction(false));
		await waitFor(() => expect(engine.started).toHaveLength(started + 1));
		fireEvent.keyDown(skip, { key: 'Escape' });
		await expectPageRevealed();
	});

	it('applies a skip recorded before hydration', async () => {
		window.jaGate = { actions: ['connect', 'skip'], ready: false, failed: false };
		renderSite(SEED_CONTENT);
		await expectPageRevealed();
		expect(soundController().isEnabled()).toBe(true);
	});

	it('takes the gate over when it comes after the time the inline script gave it', () => {
		soundController().setEnabled(true);
		window.jaGate = { actions: [gateSoundAction(true)], ready: false, failed: true };
		hydrateSite(SEED_CONTENT, () => {});
		expect(window.jaGate).toEqual({ actions: [], ready: true, failed: true });
		expect(soundController().isEnabled()).toBe(false);
		expect(document.documentElement.hasAttribute(GATE_ATTRIBUTE)).toBe(true);
		expect(
			within(gate() ?? document.body).getByRole('button', { name: LABELS.gateConnect }),
		).toBeDefined();
	});
});

describe('ExperienceProvider hydrating the gate', () => {
	afterEach(() => {
		Reflect.deleteProperty(window, 'jaGate');
	});

	/** The control of the gate named `name` in the server's markup, before hydration. */
	function serverControl(name: string): HTMLElement {
		const control = Array.from(document.querySelectorAll<HTMLElement>('[data-gate-action]')).find(
			(element) => element.textContent?.includes(name),
		);
		if (control === undefined) {
			throw new Error(`the gate has no control named ${name}`);
		}
		return control;
	}

	it('leaves focus on the control the inline script or the visitor focused before', () => {
		for (const name of [LABELS.gateConnect, LABELS.skipIntro, LABELS.sound]) {
			window.jaGate = { actions: [], ready: false, failed: false };
			hydrateSite(SEED_CONTENT, () => serverControl(name).focus());
			expect(window.jaGate.ready, name).toBe(true);
			// The control focused in the server's markup, kept by hydration.
			expect(document.activeElement, name).toBe(
				within(gate() ?? document.body).getByRole('button', { name }),
			);
			cleanup();
		}
	});

	it('focuses nothing when nothing has focus', () => {
		window.jaGate = { actions: [], ready: false, failed: false };
		hydrateSite(SEED_CONTENT, () => {});
		expect(window.jaGate.ready).toBe(true);
		expect(document.activeElement).toBe(document.body);
	});
});

describe('ExperienceProvider skipping the intro', () => {
	/** The engine's `unlock`, which a click or key press calls too (`app/lib/sound.ts`). */
	let unlock: MockInstance<() => Promise<void>>;

	beforeEach(() => {
		unlock = vi.spyOn(soundController().engine, 'unlock').mockResolvedValue(undefined);
	});

	afterEach(() => {
		vi.restoreAllMocks();
		Reflect.deleteProperty(window, 'jaGate');
	});

	function skipButton(): HTMLElement {
		return within(gate() ?? document.body).getByRole('button', { name: LABELS.skipIntro });
	}

	it('unlocks the sound engine for a skip recorded before hydration', async () => {
		window.jaGate = { actions: ['skip'], ready: false, failed: false };
		renderSite(SEED_CONTENT);
		await expectPageRevealed();
		expect(unlock).toHaveBeenCalledOnce();
	});

	it('unlocks the sound engine for a click on Skip intro', async () => {
		renderSite(SEED_CONTENT);
		fireEvent.click(skipButton());
		await expectPageRevealed();
		expect(unlock).toHaveBeenCalledOnce();
	});

	it('unlocks the sound engine for Escape on the gate and during the intro', async () => {
		renderSite(SEED_CONTENT);
		fireEvent.keyDown(document.body, { key: 'Escape' });
		await expectPageRevealed();
		expect(unlock, 'by the key press, then by the skip').toHaveBeenCalledTimes(2);

		cleanup();
		document.documentElement.setAttribute(GATE_ATTRIBUTE, '');
		renderSite(SEED_CONTENT);
		fireEvent.click(
			within(gate() ?? document.body).getByRole('button', { name: LABELS.gateConnect }),
		);
		unlock.mockClear();
		fireEvent.keyDown(skipButton(), { key: 'Escape' });
		await expectPageRevealed();
		expect(unlock, 'by the key press, then by the skip').toHaveBeenCalledTimes(2);
	});
});
