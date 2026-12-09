// @vitest-environment happy-dom

import type { IntroContent, IntroController, IntroOptions } from '@jonathan-about/intro';
import { SEED_CONTENT } from '@jonathan-about/intro/fixtures/seed-content';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TerminalFrame, TerminalPage } from '../app/components/Terminal.tsx';
import { ExperienceProvider } from '../app/lib/experience.tsx';
import { GATE_ATTRIBUTE } from '../app/lib/gate.ts';
import type { IntroModule } from '../app/lib/intro-host.ts';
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

beforeEach(() => {
	document.title = 'skills | Jane Doe';
	// What the inline script of <head> does on a first visit.
	document.documentElement.setAttribute(GATE_ATTRIBUTE, '');
});

afterEach(() => {
	cleanup();
	document.documentElement.removeAttribute(GATE_ATTRIBUTE);
});

function renderSite(intro: IntroContent | null): void {
	render(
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
		</MemoryRouter>,
	);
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

	it('disables the replay button, and the replay command says the intro is not available', async () => {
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
		expect(screen.getByRole('log').textContent).toContain('replay: the intro is not available');
		expect(gate()).toBeNull();
		expect(engine.loads.count).toBe(0);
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
});
