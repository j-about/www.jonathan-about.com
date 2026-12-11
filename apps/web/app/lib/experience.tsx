/**
 * State of the interactive terminal shared by the whole document and kept
 * across client-side navigation: sound, the gate and the intro, and the
 * screen-reader announcer.
 *
 * The provider sits in the root layout, which persists across navigation and
 * error pages, so the sound engine, the running hum and the intro host live
 * as long as the document.
 */

import type { IntroContent, IntroPhaseId } from '@jonathan-about/intro';
import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from 'react';
import { Gate } from '../components/Gate.tsx';
import type { InterfaceLabels } from './content.ts';
import { CONTENT_ID } from './focus.ts';
import {
	GATE_ATTRIBUTE,
	gateKeyResponse,
	markIntroSeen,
	REVEAL_ATTRIBUTE,
	takeQueuedGateActions,
} from './gate.ts';
import { INTRO_FACE_FAMILIES } from './intro-faces.ts';
import { createIntroHost, type IntroHost, type IntroSession } from './intro-host.ts';
import { INTRO_LOADER } from './intro-loader.ts';
import { prefersReducedMotion, soundController } from './sound.ts';

/** What covers the terminal: nothing, the gate, or the running intro. */
export type Overlay = 'none' | 'gate' | 'intro';

export interface Experience {
	readonly soundEnabled: boolean;
	setSoundEnabled(enabled: boolean): void;
	/** Whether `replay` can play the intro. */
	readonly introAvailable: boolean;
	/** Plays the intro again over the page. */
	replay(): void;
	readonly overlay: Overlay;
	/** Reads `message` to screen readers. */
	announce(message: string): void;
	/** Plays a typing tick (page change animation). */
	tick(): void;
}

const ExperienceContext = createContext<Experience | null>(null);

/** Phase of the intro in which the terminal fades in under the intro's layer. */
const TERMINAL_PHASE: IntroPhaseId = 10;

/** Sound is on by default; the server cannot read the visitor's stored choice. */
const SERVER_SOUND_ENABLED = true;

function subscribeSound(listener: () => void): () => void {
	return soundController().subscribe(listener);
}

function readSoundEnabled(): boolean {
	return soundController().isEnabled();
}

function readServerSoundEnabled(): boolean {
	return SERVER_SOUND_ENABLED;
}

let introHost: IntroHost | null = null;

/** The document's intro host, created on first use; browser only. */
function sharedIntroHost(): IntroHost {
	introHost ??= createIntroHost({ loader: INTRO_LOADER, faces: INTRO_FACE_FAMILIES });
	return introHost;
}

function showFps(): boolean {
	return new URLSearchParams(window.location.search).has('fps');
}

/** Moves focus to the page's main content after the gate or the intro. */
function focusContent(): void {
	document.getElementById(CONTENT_ID)?.focus({ preventScroll: true });
}

/** Shows the terminal under the intro's layer during its last phase. */
function showTerminalUnderIntro(phase: IntroPhaseId): void {
	if (phase === TERMINAL_PHASE) {
		document.documentElement.setAttribute(REVEAL_ATTRIBUTE, '');
	}
}

export function ExperienceProvider({
	showGate,
	intro,
	introModules,
	labels,
	name,
	children,
}: {
	/** Whether the server rendered the gate (first visit of the browser session). */
	readonly showGate: boolean;
	readonly intro: IntroContent | null;
	/** Paths of the engine's module scripts, preloaded at low priority while the gate shows. */
	readonly introModules: readonly string[];
	/** Labels of `site_settings`; `null` when content is unavailable (no gate then). */
	readonly labels: InterfaceLabels | null;
	/** Accessible name of the gate. */
	readonly name: string;
	readonly children: ReactNode;
}): ReactNode {
	const [overlay, setOverlay] = useState<Overlay>(showGate && labels !== null ? 'gate' : 'none');
	const [announcement, setAnnouncement] = useState('');
	const soundEnabled = useSyncExternalStore(
		subscribeSound,
		readSoundEnabled,
		readServerSoundEnabled,
	);
	const stageRef = useRef<HTMLDivElement>(null);
	const sessionRef = useRef<IntroSession | null>(null);
	const introAvailable = intro !== null;

	const announce = useCallback((message: string): void => {
		setAnnouncement('');
		window.requestAnimationFrame(() => setAnnouncement(message));
	}, []);

	/** Set when the gate or the intro ends: focus moves to the page once the terminal is shown. */
	const focusPendingRef = useRef(false);

	const reveal = useCallback((): void => {
		sessionRef.current = null;
		const root = document.documentElement;
		root.removeAttribute(GATE_ATTRIBUTE);
		root.removeAttribute(REVEAL_ATTRIBUTE);
		soundController().engine.startHum();
		focusPendingRef.current = true;
		setOverlay('none');
		announce(document.title);
	}, [announce]);

	const pendingIntroRef = useRef(false);

	const startPendingIntro = useCallback((): void => {
		const stage = stageRef.current;
		if (!pendingIntroRef.current || stage === null) {
			return;
		}
		pendingIntroRef.current = false;
		sessionRef.current?.destroy();
		sessionRef.current = sharedIntroHost().start({
			container: stage,
			content: intro,
			reducedMotion: prefersReducedMotion(),
			sound: soundController().engine,
			showFps: showFps(),
			onPhaseChange: showTerminalUnderIntro,
			onEnd: reveal,
		});
	}, [intro, reveal]);

	const playIntro = useCallback((): void => {
		if (!introAvailable) {
			reveal();
			return;
		}
		document.documentElement.setAttribute(GATE_ATTRIBUTE, '');
		pendingIntroRef.current = true;
		if (overlay === 'intro') {
			startPendingIntro();
		} else {
			setOverlay('intro');
		}
	}, [introAvailable, overlay, reveal, startPendingIntro]);

	// Connecting, skipping and replaying are the visitor's interactions with the gate and the
	// intro: each unlocks the sound engine, as any click or key press does (`app/lib/sound.ts`),
	// also when the inline script of <head> recorded it and the provider replays it later. Whether
	// the browser lets audio start then is its autoplay policy (docs/sound.md).
	const connect = useCallback((): void => {
		markIntroSeen();
		const { engine } = soundController();
		void engine.unlock();
		engine.powerOn();
		playIntro();
	}, [playIntro]);

	const skip = useCallback((): void => {
		markIntroSeen();
		void soundController().engine.unlock();
		const session = sessionRef.current;
		if (session === null) {
			reveal();
		} else {
			session.skip();
		}
	}, [reveal]);

	const replay = useCallback((): void => {
		if (!introAvailable || overlay !== 'none') {
			return;
		}
		const { engine } = soundController();
		void engine.unlock();
		engine.powerOn();
		playIntro();
	}, [introAvailable, overlay, playIntro]);

	const setSoundEnabled = useCallback((enabled: boolean): void => {
		soundController().setEnabled(enabled);
	}, []);

	const tick = useCallback((): void => {
		soundController().engine.tick();
	}, []);

	// The gate's key rule (`gateKeyResponse`) while the gate or the intro shows: Enter connects
	// unless a control has focus (a focused button handles Enter with its own click), Escape
	// skips, and a key held down acts once, so the Enter that connected or replayed does not also
	// press `Skip intro`, which takes focus when the intro starts. A layout effect, declared before
	// the one that takes over from the inline script of <head>: the listener is in place in the
	// same commit as the takeover, so no key press falls between the two.
	useLayoutEffect(() => {
		if (overlay === 'none') {
			return;
		}
		const onKeyDown = (event: KeyboardEvent): void => {
			const response = gateKeyResponse(event, overlay);
			if (response === 'none') {
				return;
			}
			event.preventDefault();
			if (response === 'connect') {
				connect();
			} else if (response === 'skip') {
				skip();
			}
		};
		document.addEventListener('keydown', onKeyDown);
		return () => {
			document.removeEventListener('keydown', onKeyDown);
		};
	}, [overlay, connect, skip]);

	// The inline script of <head> has the final say on the gate: it does not
	// set the attribute when the session cookie says the intro was seen, and
	// removes it when it has shown the page itself, the application having not
	// taken over in time. Once the gate is decided, the provider handles its
	// keys and clicks, and what the inline script recorded meanwhile is
	// replayed: the last sound choice, then the last connect or skip, which
	// unlocks the sound engine outside the visitor's click or key press.
	// biome-ignore lint/correctness/useExhaustiveDependencies: the gate is decided once per document, on hydration.
	useLayoutEffect(() => {
		if (overlay !== 'gate') {
			soundController().engine.startHum();
			return;
		}
		if (!document.documentElement.hasAttribute(GATE_ATTRIBUTE)) {
			soundController().engine.startHum();
			setOverlay('none');
			return;
		}
		if (introAvailable) {
			sharedIntroHost().prefetch(introModules);
		}
		const queued = takeQueuedGateActions();
		if (queued.soundEnabled !== null) {
			setSoundEnabled(queued.soundEnabled);
		}
		if (queued.action === 'connect') {
			connect();
		} else if (queued.action === 'skip') {
			skip();
		}
	}, []);

	// The intro starts once its stage is in the document.
	useLayoutEffect(() => {
		if (overlay === 'intro') {
			startPendingIntro();
		}
	}, [overlay, startPendingIntro]);

	// Once the gate or the intro is gone, the terminal is no longer hidden or
	// inert, and focus moves to the page.
	useLayoutEffect(() => {
		if (overlay === 'none' && focusPendingRef.current) {
			focusPendingRef.current = false;
			focusContent();
		}
	}, [overlay]);

	useEffect(
		() => () => {
			sessionRef.current?.destroy();
		},
		[],
	);

	const experience = useMemo<Experience>(
		() => ({
			soundEnabled,
			setSoundEnabled,
			introAvailable,
			replay,
			overlay,
			announce,
			tick,
		}),
		[soundEnabled, setSoundEnabled, introAvailable, replay, overlay, announce, tick],
	);

	return (
		<ExperienceContext value={experience}>
			{children}
			{labels === null || overlay === 'none' ? null : (
				<Gate
					name={name}
					labels={labels}
					overlay={overlay}
					stageRef={stageRef}
					soundEnabled={soundEnabled}
					onConnect={connect}
					onSkip={skip}
					onSoundToggle={() => setSoundEnabled(!soundEnabled)}
				/>
			)}
			<p className="visually-hidden" role="status" aria-live="polite" data-announcer="">
				{announcement}
			</p>
		</ExperienceContext>
	);
}

export function useExperience(): Experience | null {
	return useContext(ExperienceContext);
}
