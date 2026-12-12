/**
 * Terminal window of every page.
 *
 * `TerminalFrame` is the window itself, rendered once by the root layout and
 * kept across client-side navigation: skip link, main area, menu, command
 * line and status bar. Without content (the 503 page, and the 500 page when
 * `site_settings` cannot be read either) it keeps the skip link, the main
 * area and the status bar, with the labels of `app/lib/static-labels.ts`, so
 * the sound toggle is there. `TerminalPage` is what each page puts in the main
 * area: the prompt line with the command that opened the page, and the
 * output, followed by the log of what commands typed on this page printed.
 *
 * The output is a sequence of blocks. Every element marked `data-block` is
 * one block: blocks never nest, and a heading (`data-keep-with-next`) belongs
 * with the block that follows it. In the browser the frame splits the output
 * into screen-sized parts along these blocks (`app/lib/use-screens.ts`),
 * follows the links of the output to a fragment of it on the client
 * (`app/lib/fragment-links.ts`) and plays the page change animation
 * (`app/lib/typing.ts`).
 *
 * While the intro plays over it, the frame is inert: nothing in it can be
 * focused or read until the intro ends, including during the intro's last
 * phase, when the frame shows through the fading intro.
 */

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
} from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import {
	type CommandContext,
	type OutputLine,
	type ProjectEntry,
	runCommand,
} from '../lib/commands.ts';
import type { CommandHelpEntry, InterfaceLabels, PageEntry, TrackingIds } from '../lib/content.ts';
import { useExperience } from '../lib/experience.tsx';
import { CONTENT_ID, handFocusFrom, onDisplay } from '../lib/focus.ts';
import { useFragmentLinks } from '../lib/fragment-links.ts';
import { screenAnnouncement, TERMINAL_CLASS } from '../lib/screens.ts';
import { prefersReducedMotion } from '../lib/sound.ts';
import { STATIC_LABELS, type TerminalLabels } from '../lib/static-labels.ts';
import { openCookieSettings } from '../lib/tracking.ts';
import { finishOnInteraction, type PageChangeAnimation, playPageChange } from '../lib/typing.ts';
import { useScreens } from '../lib/use-screens.ts';
import { CommandLine } from './CommandLine.tsx';
import { Menu } from './Menu.tsx';
import { PromptLine } from './Prompt.tsx';
import { StatusBar } from './StatusBar.tsx';

export { PROMPT, PromptLine } from './Prompt.tsx';

export interface TerminalChrome {
	readonly labels: InterfaceLabels;
	readonly pages: readonly PageEntry[];
	readonly tracking: TrackingIds | null;
}

/** What the command line knows besides the pages. */
export interface TerminalCommands {
	readonly projects: readonly ProjectEntry[];
	readonly help: readonly CommandHelpEntry[];
}

/** A command typed on the current page and what it printed. */
export interface TranscriptEntry {
	readonly id: number;
	readonly command: string;
	readonly lines: readonly OutputLine[];
}

interface TerminalSession {
	/** Whether the terminal has a command line: the output then ends with its log. */
	readonly commandLine: boolean;
	readonly transcript: readonly TranscriptEntry[];
	/** Set by `clear`: the page's output is cleared until the next page. */
	readonly cleared: boolean;
	run(command: string): void;
}

const TerminalSessionContext = createContext<TerminalSession | null>(null);

function TranscriptLine({
	line,
	onRun,
}: {
	readonly line: OutputLine;
	readonly onRun: ((command: string) => void) | undefined;
}): ReactNode {
	switch (line.kind) {
		case 'text':
			return (
				<p data-block="" className="verbatim-line">
					{line.text}
				</p>
			);
		case 'help':
			return (
				<p data-block="" className="help-line">
					<span className="help-command">
						<CommandControl command={line.command} path={line.path} onRun={onRun} />
					</span>
					{line.description === '' ? null : (
						<span className="help-description"> {line.description}</span>
					)}
				</p>
			);
		case 'link':
			return (
				<p data-block="" className="command-link">
					<CommandControl command={line.label} path={line.path} onRun={onRun} />
				</p>
			);
		case 'run':
			return (
				<p data-block="" className="command-link">
					<CommandControl command={line.command} path={null} onRun={onRun} />
				</p>
			);
	}
}

/** A command of the log: a link to the page it opens, or a button that runs it. */
function CommandControl({
	command,
	path,
	onRun,
}: {
	readonly command: string;
	readonly path: string | null;
	readonly onRun: ((command: string) => void) | undefined;
}): ReactNode {
	if (path !== null) {
		return <Link to={path}>{command}</Link>;
	}
	return (
		<button
			type="button"
			className="link-button"
			disabled={onRun === undefined}
			onClick={() => onRun?.(command)}
		>
			{command}
		</button>
	);
}

/**
 * Log of what the commands typed on the page printed. It is in the page,
 * empty, before the first command, so that assistive technologies announce
 * each output as it is added to it.
 */
function Transcript({
	entries,
	onRun,
}: {
	readonly entries: readonly TranscriptEntry[];
	readonly onRun: ((command: string) => void) | undefined;
}): ReactNode {
	return (
		<div className="transcript" role="log">
			{entries.map((entry) => (
				<div key={entry.id} className="transcript-entry">
					<PromptLine command={entry.command} block="" keepWithNext={entry.lines.length > 0} />
					{entry.lines.map((line, index) => (
						<TranscriptLine key={index} line={line} onRun={onRun} />
					))}
				</div>
			))}
		</div>
	);
}

/** The part of the terminal that belongs to a page: prompt line and output. */
export function TerminalPage({
	command,
	children,
}: {
	readonly command: string;
	readonly children: ReactNode;
}): ReactNode {
	const session = useContext(TerminalSessionContext);
	const cleared = session?.cleared === true;
	return (
		<>
			<PromptLine command={cleared ? '' : command} />
			<div className="output" data-output="">
				{cleared ? null : children}
				{session?.commandLine === true ? (
					<Transcript entries={session.transcript} onRun={session.run} />
				) : null}
			</div>
		</>
	);
}

/** Whether `target` is a field that uses the arrow keys itself. */
function isTextField(target: EventTarget | null): boolean {
	return (
		target instanceof HTMLElement &&
		(target.isContentEditable || target.closest('input, textarea, select') !== null)
	);
}

function screenStep(event: KeyboardEvent): -1 | 0 | 1 {
	if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
		return 0;
	}
	switch (event.key) {
		case 'PageDown':
			return 1;
		case 'PageUp':
			return -1;
		case 'ArrowDown':
		case 'ArrowRight':
			return isTextField(event.target) ? 0 : 1;
		case 'ArrowUp':
		case 'ArrowLeft':
			return isTextField(event.target) ? 0 : -1;
		default:
			return 0;
	}
}

export function TerminalFrame({
	chrome,
	commands,
	children,
}: {
	/** Labels and menu from Directus, `null` when content is unavailable. */
	readonly chrome: TerminalChrome | null;
	readonly commands: TerminalCommands | null;
	readonly children: ReactNode;
}): ReactNode {
	const location = useLocation();
	const navigate = useNavigate();
	const experience = useExperience();
	const terminalRef = useRef<HTMLDivElement>(null);
	const screens = useScreens(terminalRef);
	useFragmentLinks(terminalRef);
	const [transcript, setTranscript] = useState<readonly TranscriptEntry[]>([]);
	const [cleared, setCleared] = useState(false);
	const [history, setHistory] = useState<readonly string[]>([]);
	const [shownPath, setShownPath] = useState(location.pathname);
	const nextEntryId = useRef(0);
	/** Path of the page laid out last, `null` before the first page. */
	const laidOutPathRef = useRef<string | null>(null);
	/** Path of the page focused and announced last, `null` before the first page. */
	const announcedPathRef = useRef<string | null>(null);
	const animationRef = useRef<PageChangeAnimation | null>(null);

	if (shownPath !== location.pathname) {
		setShownPath(location.pathname);
		setTranscript([]);
		setCleared(false);
	}

	const announce = experience?.announce;
	const tick = experience?.tick;
	const overlay = experience?.overlay ?? 'none';

	// A new page (or a new address on the same page): split it into screens,
	// play the page change, move focus to it and announce it.
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs for each new location only.
	useLayoutEffect(() => {
		screens.layout('address');
		const previousPath = laidOutPathRef.current;
		laidOutPathRef.current = location.pathname;
		if (previousPath === null || previousPath === location.pathname) {
			return;
		}
		const main = terminalRef.current?.querySelector('main') ?? null;
		const output = main?.querySelector<HTMLElement>('[data-output]') ?? null;
		animationRef.current?.finish();
		animationRef.current = null;
		if (output !== null && !prefersReducedMotion()) {
			const animation = playPageChange({
				command: main?.querySelector<HTMLElement>('.prompt-command') ?? null,
				output,
				...(tick === undefined ? {} : { onType: tick }),
			});
			if (animation !== null) {
				animationRef.current = animation;
				finishOnInteraction(animation);
			}
		}
	}, [location.key]);

	// Focus and announcement of a new page, once the previous page is gone and the new one
	// placed (`app/lib/scroll.ts`). Focus in the main area stays there while the new page leaves
	// it on the display, as on the menu link followed. While the gate or the intro covers the
	// page, neither happens: when it ends, focus moves to the page and its title is announced
	// then (`app/lib/experience.tsx`).
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs for each new page only.
	useEffect(() => {
		const previousPath = announcedPathRef.current;
		announcedPathRef.current = shownPath;
		if (previousPath === null || overlay !== 'none') {
			return;
		}
		const main = document.getElementById(CONTENT_ID);
		const active = document.activeElement;
		const typing = active?.closest('[data-command-input]') != null;
		const kept = active !== null && main?.contains(active) === true && onDisplay(active);
		if (!typing && main !== null && !kept) {
			main.focus({ preventScroll: true });
		}
		announce?.(document.title);
	}, [shownPath]);

	// Commands print at the end of the output: show the last screen.
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs when the transcript changes only.
	useLayoutEffect(() => {
		if (transcript.length > 0 || cleared) {
			screens.layout('last');
		}
	}, [transcript, cleared]);

	const labels: TerminalLabels = chrome?.labels ?? STATIC_LABELS;
	const announcementTemplate = labels.screenAnnouncement;

	const goToScreen = useCallback(
		(index: number): void => {
			if (!screens.show(index)) {
				return;
			}
			const position = Math.min(Math.max(1, index + 1), screens.state.count);
			announce?.(screenAnnouncement(announcementTemplate, position, screens.state.count));
		},
		[announce, announcementTemplate, screens],
	);

	const position = screens.state.position;
	const count = screens.state.count;
	const mode = screens.state.mode;

	useEffect(() => {
		if (mode !== 'fit' || overlay !== 'none') {
			return;
		}
		const onKeyDown = (event: KeyboardEvent): void => {
			if (event.defaultPrevented) {
				return;
			}
			const step = screenStep(event);
			const target = position - 1 + step;
			if (step === 0 || target < 0 || target >= count) {
				return;
			}
			event.preventDefault();
			goToScreen(target);
		};
		document.addEventListener('keydown', onKeyDown);
		return () => {
			document.removeEventListener('keydown', onKeyDown);
		};
	}, [count, goToScreen, mode, overlay, position]);

	const commandContext = useMemo<CommandContext | null>(
		() =>
			chrome === null
				? null
				: {
						pages: chrome.pages,
						projects: commands?.projects ?? [],
						help: commands?.help ?? [],
						labels: chrome.labels,
						currentPath: location.pathname,
						soundEnabled: experience?.soundEnabled ?? true,
						introAvailable: experience?.introAvailable === true,
					},
		[chrome, commands, location.pathname, experience?.soundEnabled, experience?.introAvailable],
	);

	const print = useCallback((command: string, lines: readonly OutputLine[]): void => {
		const id = nextEntryId.current;
		nextEntryId.current += 1;
		setCleared(false);
		setTranscript((entries) => [...entries, { id, command, lines }]);
	}, []);

	const run = useCallback(
		(input: string): void => {
			if (commandContext === null) {
				return;
			}
			const command = input.trim();
			if (command !== '') {
				setHistory((entries) => (entries.at(-1) === command ? entries : [...entries, command]));
			}
			const result = runCommand(input, commandContext);
			const terminal = terminalRef.current;
			const main = terminal?.querySelector('main') ?? null;
			switch (result.kind) {
				case 'none':
					return;
				case 'navigate':
					if (result.path === location.pathname) {
						handFocusFrom(terminal?.querySelector('[data-output] > [role="log"]') ?? null, main);
						setTranscript([]);
						setCleared(false);
						goToScreen(0);
					} else {
						void navigate(result.path);
					}
					return;
				case 'print':
					print(command, result.lines);
					return;
				case 'clear':
					handFocusFrom(terminal?.querySelector('[data-output]') ?? null, main);
					setTranscript([]);
					setCleared(true);
					return;
				case 'replay':
					experience?.replay();
					return;
				case 'sound':
					experience?.setSoundEnabled(result.enabled);
					print(command, result.lines);
					return;
			}
		},
		[commandContext, experience, goToScreen, location.pathname, navigate, print],
	);

	const session = useMemo<TerminalSession>(
		() => ({ commandLine: commandContext !== null, transcript, cleared, run }),
		[commandContext, transcript, cleared, run],
	);

	const openSettings = useCallback((): void => {
		if (!openCookieSettings()) {
			void navigate('/legal');
		}
	}, [navigate]);

	return (
		<TerminalSessionContext value={session}>
			<div className={TERMINAL_CLASS} ref={terminalRef} inert={overlay === 'intro'}>
				<a className="skip-link" href={`#${CONTENT_ID}`}>
					{labels.skipLink === '' ? STATIC_LABELS.skipLink : labels.skipLink}
				</a>
				<main id={CONTENT_ID} className="screen" tabIndex={-1}>
					{children}
					{chrome === null ? null : <Menu pages={chrome.pages} currentPath={location.pathname} />}
				</main>
				<footer className="console">
					{chrome === null || commandContext === null ? null : (
						<CommandLine
							placeholder={chrome.labels.commandPlaceholder}
							helpLabel={chrome.labels.help}
							context={commandContext}
							history={history}
							onRun={run}
						/>
					)}
					<StatusBar
						labels={labels}
						pager={{
							position,
							count,
							onPrevious: () => goToScreen(position - 2),
							onNext: () => goToScreen(position),
						}}
						{...(experience === null
							? {}
							: {
									sound: {
										on: experience.soundEnabled,
										onToggle: () => experience.setSoundEnabled(!experience.soundEnabled),
									},
								})}
						{...(experience?.introAvailable === true ? { onReplay: experience.replay } : {})}
						{...(chrome === null || chrome.tracking === null
							? {}
							: { cookieSettings: { onOpen: openSettings } })}
					/>
				</footer>
			</div>
		</TerminalSessionContext>
	);
}
