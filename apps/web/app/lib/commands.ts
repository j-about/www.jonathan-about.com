/**
 * The optional command line: what each typed command does, and the
 * completion of a partly typed one.
 *
 * | Command          | Effect                                                             |
 * | ---------------- | ------------------------------------------------------------------ |
 * | `help`           | prints `site_settings.ui_command_help`, each command a control     |
 * | `ls`             | prints the pages of the menu, as links                             |
 * | `cd <page>`      | opens a page (`cd`, `cd ~` and `cd /` open the home page)          |
 * | `cat <project>`  | opens a project                                                    |
 * | `whoami`         | opens the home page                                                |
 * | `contact`        | opens the contact page                                             |
 * | `legal`          | opens the legal page                                               |
 * | `clear`          | clears the screen                                                  |
 * | `replay`         | plays the intro again, or prints `replay: <ui_replay_unavailable>` |
 * | `sound [on|off]` | switches sound (toggles without an argument) and prints its state  |
 *
 * Anything else answers `<typed>: <ui_not_found>` followed by
 * `<ui_suggestions>` and the closest commands, or `help` when none is close.
 * Every result is data; the terminal renders it and performs the navigation.
 */

import type { CommandHelpEntry, InterfaceLabels, PageEntry } from './content.ts';
import { BUILT_IN_COMMANDS, isBuiltInCommand, pageCommand, projectCommand } from './routes.ts';
import { closestCandidates } from './suggestions.ts';

/** A project as the command line knows it. */
export interface ProjectEntry {
	readonly slug: string;
	readonly title: string;
}

/** Strings of `site_settings` that the commands print. */
export type CommandLabels = Pick<
	InterfaceLabels,
	'notFound' | 'suggestions' | 'sound' | 'soundOn' | 'soundOff' | 'replayUnavailable'
>;

export interface CommandContext {
	/** Pages the website renders, in menu order. */
	readonly pages: readonly PageEntry[];
	readonly projects: readonly ProjectEntry[];
	readonly help: readonly CommandHelpEntry[];
	readonly labels: CommandLabels;
	/** Path of the page on screen. */
	readonly currentPath: string;
	readonly soundEnabled: boolean;
	/** Whether `replay` has an intro to play. */
	readonly introAvailable: boolean;
}

/** One line printed by a command. */
export type OutputLine =
	| { readonly kind: 'text'; readonly text: string }
	/**
	 * An entry of `help`: the command, rendered as a link to `path` when it
	 * opens a page typed alone, otherwise as a button that runs it.
	 */
	| {
			readonly kind: 'help';
			readonly command: string;
			readonly description: string;
			readonly path: string | null;
	  }
	/** A command that opens a page; rendered as a link to `path`. */
	| { readonly kind: 'link'; readonly label: string; readonly path: string }
	/** A command that does not open a page; rendered as a button that runs it. */
	| { readonly kind: 'run'; readonly command: string };

export type CommandResult =
	| { readonly kind: 'none' }
	| { readonly kind: 'navigate'; readonly path: string }
	| { readonly kind: 'print'; readonly lines: readonly OutputLine[] }
	| { readonly kind: 'clear' }
	| { readonly kind: 'replay' }
	| {
			readonly kind: 'sound';
			readonly enabled: boolean;
			readonly lines: readonly OutputLine[];
	  };

/** Words of a command line: lower-case, split on white space. */
export function parseCommandLine(input: string): readonly string[] {
	return input
		.trim()
		.toLowerCase()
		.split(/\s+/)
		.filter((word) => word !== '');
}

function pageByRoute(context: CommandContext, route: string): PageEntry | undefined {
	return context.pages.find((page) => page.route === route);
}

/** Parent path: `/projects/<slug>` → `/projects`, anything else → `/`. */
function parentPath(path: string): string {
	const trimmed = path.replace(/\/+$/, '');
	const index = trimmed.lastIndexOf('/');
	return index <= 0 ? '/' : trimmed.slice(0, index);
}

/** Path of a `cd` or `cat` argument, or `null` when it names nothing. */
function resolveTarget(context: CommandContext, argument: string): string | null {
	if (argument === '' || argument === '~' || argument === '/' || argument === '~/') {
		return pageByRoute(context, '/') === undefined ? null : '/';
	}
	if (argument === '..') {
		const parent = parentPath(context.currentPath);
		return parent === '/' || pageByRoute(context, parent) !== undefined ? parent : '/';
	}
	if (argument === '.') {
		return context.currentPath;
	}
	const name = argument.replace(/^~?\/+/, '').replace(/\/+$/, '');
	const page = context.pages.find(
		(entry) => entry.command.toLowerCase() === name || entry.route === `/${name}`,
	);
	if (page !== undefined) {
		return page.route;
	}
	const slug = name.startsWith('projects/') ? name.slice('projects/'.length) : name;
	const project = context.projects.find((entry) => entry.slug === slug);
	return project === undefined ? null : `/projects/${project.slug}`;
}

interface Candidate {
	readonly name: string;
	readonly command: string;
	readonly path: string | null;
}

function candidates(context: CommandContext): Candidate[] {
	const pageCandidates = context.pages
		.filter((page) => page.command !== '')
		.map((page) => ({
			name: page.command,
			command: pageCommand(page.command),
			path: page.route,
		}));
	const projectCandidates = context.projects.map((project) => ({
		name: project.slug,
		command: projectCommand(project.slug),
		path: `/projects/${project.slug}`,
	}));
	const pageCommands = new Set(pageCandidates.map((candidate) => candidate.command));
	const builtIns = BUILT_IN_COMMANDS.filter(
		(command) => command !== 'cd' && command !== 'cat' && !pageCommands.has(command),
	).map((command) => ({ name: command, command, path: null }));
	return [...pageCandidates, ...projectCandidates, ...builtIns];
}

function suggestionLine(candidate: Candidate): OutputLine {
	return candidate.path === null
		? { kind: 'run', command: candidate.command }
		: { kind: 'link', label: candidate.command, path: candidate.path };
}

/** Suggested when no command is close to what was typed. */
const FALLBACK_SUGGESTION: OutputLine = { kind: 'run', command: 'help' };

/**
 * `<typed>: <ui_not_found>`, then `<ui_suggestions>` and the closest
 * commands, or `help` when none is close.
 */
export function notFoundLines(context: CommandContext, typed: string): OutputLine[] {
	const closest = closestCandidates(typed, candidates(context));
	return [
		{ kind: 'text', text: `${typed}: ${context.labels.notFound}` },
		{ kind: 'text', text: context.labels.suggestions },
		...(closest.length > 0 ? closest.map(suggestionLine) : [FALLBACK_SUGGESTION]),
	];
}

/** Path of the page that `command`, typed alone, opens; `null` when it opens none. */
function pageOpenedBy(context: CommandContext, command: string): string | null {
	if (command === 'help') {
		return null;
	}
	const result = runCommand(command, context);
	return result.kind === 'navigate' ? result.path : null;
}

function helpLines(context: CommandContext): OutputLine[] {
	const entries =
		context.help.length === 0
			? BUILT_IN_COMMANDS.map((command) => ({ command, description: '' }))
			: context.help;
	return entries.map((entry) => ({
		kind: 'help',
		command: entry.command,
		description: entry.description,
		path: pageOpenedBy(context, entry.command),
	}));
}

function lsLines(context: CommandContext): OutputLine[] {
	return context.pages
		.filter((page) => page.showInMenu && page.command !== '')
		.map((page) => ({ kind: 'link', label: page.command, path: page.route }));
}

function navigateTo(context: CommandContext, route: string, typed: string): CommandResult {
	return pageByRoute(context, route) === undefined
		? { kind: 'print', lines: notFoundLines(context, typed) }
		: { kind: 'navigate', path: route };
}

function soundResult(context: CommandContext, argument: string | undefined): CommandResult | null {
	let enabled: boolean;
	if (argument === undefined) {
		enabled = !context.soundEnabled;
	} else if (argument === 'on' || argument === 'off') {
		enabled = argument === 'on';
	} else {
		return null;
	}
	const { labels } = context;
	return {
		kind: 'sound',
		enabled,
		lines: [
			{ kind: 'text', text: `${labels.sound}: ${enabled ? labels.soundOn : labels.soundOff}` },
		],
	};
}

function replayResult(context: CommandContext): CommandResult {
	return context.introAvailable
		? { kind: 'replay' }
		: {
				kind: 'print',
				lines: [{ kind: 'text', text: `replay: ${context.labels.replayUnavailable}` }],
			};
}

/** What `input` does. */
export function runCommand(input: string, context: CommandContext): CommandResult {
	const words = parseCommandLine(input);
	const [name, argument, ...rest] = words;
	const typed = input.trim();
	if (name === undefined) {
		return { kind: 'none' };
	}
	const extra = rest.length > 0;
	switch (name) {
		case 'help':
			return extra ? notFound(context, typed) : { kind: 'print', lines: helpLines(context) };
		case 'ls':
			return argument === undefined
				? { kind: 'print', lines: lsLines(context) }
				: notFound(context, typed);
		case 'cd':
		case 'cat': {
			if (extra) {
				return notFound(context, typed);
			}
			if (name === 'cat' && argument === undefined) {
				return {
					kind: 'print',
					lines: context.projects.map((project) => ({
						kind: 'link',
						label: projectCommand(project.slug),
						path: `/projects/${project.slug}`,
					})),
				};
			}
			const path = resolveTarget(context, argument ?? '');
			return path === null ? notFound(context, typed) : { kind: 'navigate', path };
		}
		case 'whoami':
			return argument === undefined ? navigateTo(context, '/', typed) : notFound(context, typed);
		case 'contact':
			return argument === undefined
				? navigateTo(context, '/contact', typed)
				: notFound(context, typed);
		case 'legal':
			return argument === undefined
				? navigateTo(context, '/legal', typed)
				: notFound(context, typed);
		case 'clear':
			return argument === undefined ? { kind: 'clear' } : notFound(context, typed);
		case 'replay':
			return argument === undefined ? replayResult(context) : notFound(context, typed);
		case 'sound':
			return (extra ? null : soundResult(context, argument)) ?? notFound(context, typed);
		default:
			return notFound(context, typed);
	}
}

function notFound(context: CommandContext, typed: string): CommandResult {
	return { kind: 'print', lines: notFoundLines(context, typed) };
}

export interface Completion {
	/** The input completed as far as every candidate agrees. */
	readonly value: string;
	/** Every candidate that extends the input, when there is more than one. */
	readonly candidates: readonly string[];
}

function commonPrefix(values: readonly string[]): string {
	const [first = '', ...others] = values;
	let length = first.length;
	for (const value of others) {
		length = Math.min(length, value.length);
		for (let index = 0; index < length; index += 1) {
			if (value[index] !== first[index]) {
				length = index;
				break;
			}
		}
	}
	return first.slice(0, length);
}

/** Arguments that complete a command name. */
function argumentsOf(name: string, context: CommandContext): readonly string[] {
	switch (name) {
		case 'cd':
			return [
				...context.pages
					.filter((page) => page.command !== '' && !isBuiltInCommand(page.command))
					.map((page) => page.command),
				...context.projects.map((project) => `projects/${project.slug}`),
			];
		case 'cat':
			return context.projects.map((project) => project.slug);
		case 'sound':
			return ['on', 'off'];
		default:
			return [];
	}
}

/**
 * Completion of `input`: the command name while the first word is typed,
 * then the argument of `cd`, `cat` and `sound`. Returns `null` when nothing
 * extends the input.
 */
export function completeCommand(input: string, context: CommandContext): Completion | null {
	const leading = input.replace(/^\s+/, '');
	const match = /^(\S*)(\s+(\S*))?$/.exec(leading);
	if (match === null) {
		return null;
	}
	const [, first = '', separator, partial = ''] = match;
	const lowerFirst = first.toLowerCase();
	let prefix: string;
	let options: readonly string[];
	let typed: string;
	if (separator === undefined) {
		prefix = '';
		typed = lowerFirst;
		options = BUILT_IN_COMMANDS;
	} else {
		prefix = `${lowerFirst} `;
		typed = partial.toLowerCase();
		options = argumentsOf(lowerFirst, context);
	}
	const matching = options.filter((option) => option.startsWith(typed) && option !== typed);
	if (matching.length === 0 || (typed === '' && separator === undefined)) {
		return null;
	}
	const common = commonPrefix(matching);
	const value =
		matching.length === 1
			? `${prefix}${common}${separator === undefined && argumentsOf(common, context).length > 0 ? ' ' : ''}`
			: `${prefix}${common}`;
	return {
		value,
		candidates: matching.length > 1 ? matching.map((option) => `${prefix}${option}`) : [],
	};
}
