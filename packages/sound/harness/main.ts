/**
 * Manual harness of the sound engine. It wires the engine the way the website
 * does: preference read from storage, unlock on the first pointer or key
 * press, a sound toggle exposed with `aria-pressed`, reduced motion from the
 * media query and suspension while the tab is hidden.
 */
import {
	type AudioContextLike,
	createSoundEngine,
	getLocalStorage,
	isSoundEnabled,
	readSoundPreference,
	toSoundPreference,
	writeSoundPreference,
} from '../src/index.ts';
import type { SoundHarnessApi } from './api.ts';
import { renderOffline } from './offline.ts';

const CUT_MS = 150;
const DIVE_MS = 6700;
const CHARACTER_INTERVAL_MS = 20;
const TYPED_LINE = 'Establishing a session with the remote terminal, please stand by.';
const LOG_LENGTH = 20;

function element<T extends HTMLElement>(id: string, type: new () => T): T {
	const found = document.getElementById(id);
	if (!(found instanceof type)) {
		throw new Error(`The harness page has no #${id} element of the expected type.`);
	}
	return found;
}

const soundToggle = element('toggle-sound', HTMLButtonElement);
const reducedMotionToggle = element('toggle-reduced-motion', HTMLButtonElement);
const hiddenToggle = element('toggle-hidden', HTMLButtonElement);
const typed = element('typed', HTMLPreElement);
const contextState = element('context-state', HTMLElement);
const errorCount = element('error-count', HTMLElement);
const logList = element('log', HTMLOListElement);

const storage = getLocalStorage();
const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const errors: string[] = [];
let liveContext: AudioContext | null = null;
let reducedMotion = reducedMotionQuery.matches;
let simulatedHidden = false;
let typing: ReturnType<typeof setInterval> | null = null;

function log(message: string): void {
	const item = document.createElement('li');
	item.textContent = message;
	logList.prepend(item);
	while (logList.children.length > LOG_LENGTH) {
		logList.lastElementChild?.remove();
	}
}

const engine = createSoundEngine({
	enabled: isSoundEnabled(readSoundPreference(storage)),
	reducedMotion,
	audioContextFactory: (): AudioContextLike => {
		const context = new AudioContext();
		context.addEventListener('statechange', renderStatus);
		liveContext = context;
		return context;
	},
	onError: (error) => {
		errors.push(`${error.code}: ${error.message}`);
		log(`error ${error.code}: ${error.message}`);
		renderStatus();
	},
});

function renderStatus(): void {
	contextState.textContent = liveContext?.state ?? 'none';
	errorCount.textContent = String(errors.length);
	soundToggle.setAttribute('aria-pressed', String(engine.enabled));
	reducedMotionToggle.setAttribute('aria-pressed', String(reducedMotion));
	hiddenToggle.setAttribute('aria-pressed', String(simulatedHidden));
}

function applyVisibility(): void {
	engine.setSuspended(document.hidden || simulatedHidden);
	renderStatus();
}

function typeLine(): void {
	if (typing !== null) {
		return;
	}
	const characters = Array.from(TYPED_LINE);
	let index = 0;
	typed.textContent = '';
	typing = setInterval(() => {
		const character = characters[index];
		if (character === undefined) {
			if (typing !== null) {
				clearInterval(typing);
				typing = null;
			}
			return;
		}
		typed.textContent += character;
		engine.tick();
		index += 1;
	}, CHARACTER_INTERVAL_MS);
}

const actions = new Map<string, () => void>([
	[
		'unlock',
		() => {
			void engine.unlock().then(() => {
				log('unlocked');
				renderStatus();
			});
		},
	],
	['power-on', () => engine.powerOn()],
	['start-hum', () => engine.startHum()],
	['stop-hum', () => engine.stopHum()],
	['crackle-cut', () => engine.crackle(CUT_MS)],
	['crackle-dive', () => engine.crackle(DIVE_MS)],
	['tick', () => engine.tick()],
	['type-line', typeLine],
]);

function unlockOnInteraction(): void {
	void engine.unlock().then(renderStatus);
}

document.addEventListener('pointerdown', unlockOnInteraction, { capture: true });
document.addEventListener('keydown', unlockOnInteraction, { capture: true });
document.addEventListener('visibilitychange', applyVisibility);

document.addEventListener('click', (event) => {
	if (!(event.target instanceof Element)) {
		return;
	}
	const name = event.target.closest('button[data-action]')?.getAttribute('data-action') ?? null;
	const action = name === null ? undefined : actions.get(name);
	if (name === null || action === undefined) {
		return;
	}
	action();
	log(name);
	renderStatus();
});

soundToggle.addEventListener('click', () => {
	engine.setEnabled(!engine.enabled);
	writeSoundPreference(storage, toSoundPreference(engine.enabled));
	log(`sound ${engine.enabled ? 'on' : 'off'}`);
	renderStatus();
});

reducedMotionToggle.addEventListener('click', () => {
	reducedMotion = !reducedMotion;
	engine.setReducedMotion(reducedMotion);
	log(`reduced motion ${reducedMotion ? 'on' : 'off'}`);
	renderStatus();
});

reducedMotionQuery.addEventListener('change', () => {
	reducedMotion = reducedMotionQuery.matches;
	engine.setReducedMotion(reducedMotion);
	renderStatus();
});

hiddenToggle.addEventListener('click', () => {
	simulatedHidden = !simulatedHidden;
	log(`hidden ${simulatedHidden ? 'on' : 'off'}`);
	applyVisibility();
});

const api: SoundHarnessApi = {
	contextState: () => liveContext?.state ?? 'none',
	errors: () => [...errors],
	render: renderOffline,
};
window.soundHarness = api;
applyVisibility();
