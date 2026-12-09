import { describe, expect, it } from 'vitest';
import {
	type CommandContext,
	completeCommand,
	parseCommandLine,
	runCommand,
} from '../app/lib/commands.ts';
import { editDistance } from '../app/lib/suggestions.ts';
import { LABELS, PAGES } from './fixtures.ts';

const CONTEXT: CommandContext = {
	pages: PAGES,
	projects: [
		{ slug: 'alpha', title: 'Alpha' },
		{ slug: 'beta', title: 'Beta' },
	],
	help: [
		{ command: 'help', description: 'list the commands' },
		{ command: 'cd', description: 'open a page' },
	],
	labels: LABELS,
	currentPath: '/projects/alpha',
	soundEnabled: true,
	introAvailable: true,
};

describe('runCommand', () => {
	it('parses words in lower case', () => {
		expect(parseCommandLine('  CD   Skills ')).toEqual(['cd', 'skills']);
		expect(runCommand('   ', CONTEXT)).toEqual({ kind: 'none' });
	});

	it('opens pages and projects', () => {
		expect(runCommand('cd skills', CONTEXT)).toEqual({ kind: 'navigate', path: '/skills' });
		expect(runCommand('cd /education/', CONTEXT)).toEqual({ kind: 'navigate', path: '/education' });
		expect(runCommand('cd', CONTEXT)).toEqual({ kind: 'navigate', path: '/' });
		expect(runCommand('cd ~', CONTEXT)).toEqual({ kind: 'navigate', path: '/' });
		expect(runCommand('cd ..', CONTEXT)).toEqual({ kind: 'navigate', path: '/projects' });
		expect(runCommand('cd projects/beta', CONTEXT)).toEqual({
			kind: 'navigate',
			path: '/projects/beta',
		});
		expect(runCommand('cat alpha', CONTEXT)).toEqual({ kind: 'navigate', path: '/projects/alpha' });
		expect(runCommand('whoami', CONTEXT)).toEqual({ kind: 'navigate', path: '/' });
		expect(runCommand('contact', CONTEXT)).toEqual({ kind: 'navigate', path: '/contact' });
		expect(runCommand('legal', CONTEXT)).toEqual({ kind: 'navigate', path: '/legal' });
	});

	it('prints help from site settings and the pages with ls', () => {
		expect(runCommand('help', CONTEXT)).toEqual({
			kind: 'print',
			lines: [
				{ kind: 'help', command: 'help', description: 'list the commands', path: null },
				{ kind: 'help', command: 'cd', description: 'open a page', path: '/' },
			],
		});
		const ls = runCommand('ls', CONTEXT);
		expect(ls.kind === 'print' ? ls.lines : []).toEqual([
			{ kind: 'link', label: 'whoami', path: '/' },
			{ kind: 'link', label: 'skills', path: '/skills' },
			{ kind: 'link', label: 'projects', path: '/projects' },
			{ kind: 'link', label: 'education', path: '/education' },
			{ kind: 'link', label: 'contact', path: '/contact' },
		]);
		const cat = runCommand('cat', CONTEXT);
		expect(cat.kind === 'print' ? cat.lines : []).toEqual([
			{ kind: 'link', label: 'cat alpha', path: '/projects/alpha' },
			{ kind: 'link', label: 'cat beta', path: '/projects/beta' },
		]);
	});

	it('lists every built-in command when site settings have no help', () => {
		const result = runCommand('help', { ...CONTEXT, help: [] });
		expect(result.kind === 'print' ? result.lines.length : 0).toBe(10);
	});

	it('makes each command of help a link to the page it opens, or a button that runs it', () => {
		const result = runCommand('help', { ...CONTEXT, help: [] });
		const targets = result.kind === 'print' ? result.lines : [];
		expect(
			targets.map((line) => (line.kind === 'help' ? [line.command, line.path] : [line.kind])),
		).toEqual([
			['help', null],
			['ls', null],
			['cd', '/'],
			['cat', null],
			['whoami', '/'],
			['contact', '/contact'],
			['legal', '/legal'],
			['clear', null],
			['replay', null],
			['sound', null],
		]);
		const withoutLegal = runCommand('help', {
			...CONTEXT,
			pages: PAGES.filter((page) => page.route !== '/legal'),
			help: [{ command: 'legal', description: 'open the legal notice' }],
		});
		expect(withoutLegal.kind === 'print' ? withoutLegal.lines : []).toEqual([
			{ kind: 'help', command: 'legal', description: 'open the legal notice', path: null },
		]);
	});

	it('clears, replays and switches sound', () => {
		expect(runCommand('clear', CONTEXT)).toEqual({ kind: 'clear' });
		expect(runCommand('replay', CONTEXT)).toEqual({ kind: 'replay' });
		expect(runCommand('sound', CONTEXT)).toMatchObject({ kind: 'sound', enabled: false });
		expect(runCommand('sound on', { ...CONTEXT, soundEnabled: false })).toMatchObject({
			kind: 'sound',
			enabled: true,
		});
		expect(runCommand('sound off', CONTEXT)).toMatchObject({ kind: 'sound', enabled: false });
	});

	it('prints the sound state with the labels of site settings', () => {
		expect(runCommand('sound on', { ...CONTEXT, soundEnabled: false })).toEqual({
			kind: 'sound',
			enabled: true,
			lines: [{ kind: 'text', text: `${LABELS.sound}: ${LABELS.soundOn}` }],
		});
		expect(runCommand('sound off', CONTEXT)).toEqual({
			kind: 'sound',
			enabled: false,
			lines: [{ kind: 'text', text: `${LABELS.sound}: ${LABELS.soundOff}` }],
		});
	});

	it('prints the replay label of site settings when there is no intro to play', () => {
		expect(runCommand('replay', { ...CONTEXT, introAvailable: false })).toEqual({
			kind: 'print',
			lines: [{ kind: 'text', text: `replay: ${LABELS.replayUnavailable}` }],
		});
	});

	it('answers unknown commands with the label of site settings and suggestions', () => {
		expect(runCommand('hepl', CONTEXT)).toEqual({
			kind: 'print',
			lines: [
				{ kind: 'text', text: 'hepl: command not found' },
				{ kind: 'text', text: LABELS.suggestions },
				{ kind: 'run', command: 'help' },
			],
		});
		const skills = runCommand('cd skils', CONTEXT);
		expect(skills.kind === 'print' ? skills.lines : []).toContainEqual({
			kind: 'link',
			label: 'cd skills',
			path: '/skills',
		});
		expect(runCommand('sound loud', CONTEXT).kind).toBe('print');
		expect(runCommand('clear now', CONTEXT).kind).toBe('print');
		expect(runCommand('cat gamma', CONTEXT).kind).toBe('print');
	});

	it('points to help when no command is close to what was typed', () => {
		for (const typed of ['zzzzzzzz', 'foo', 'about', 'cd nowhere', 'cat gamma']) {
			expect(runCommand(typed, CONTEXT), typed).toEqual({
				kind: 'print',
				lines: [
					{ kind: 'text', text: `${typed}: ${LABELS.notFound}` },
					{ kind: 'text', text: LABELS.suggestions },
					{ kind: 'run', command: 'help' },
				],
			});
		}
	});

	it('suggests the command named by the first word of a line it does not accept', () => {
		const suggestions = (typed: string): readonly unknown[] => {
			const result = runCommand(typed, CONTEXT);
			return result.kind === 'print' ? result.lines.slice(2) : [];
		};
		expect(suggestions('ls -la')[0]).toEqual({ kind: 'run', command: 'ls' });
		expect(suggestions('sound loud')[0]).toEqual({ kind: 'run', command: 'sound' });
		expect(suggestions('clear now')[0]).toEqual({ kind: 'run', command: 'clear' });
		expect(suggestions('whoami --all')[0]).toEqual({ kind: 'link', label: 'whoami', path: '/' });
	});

	it('counts an exchange of adjacent letters as one edit', () => {
		expect(editDistance('hepl', 'help')).toBe(1);
		expect(editDistance('ca', 'abc')).toBe(3);
	});
});

describe('completeCommand', () => {
	it('completes command names and adds a space before arguments', () => {
		expect(completeCommand('he', CONTEXT)).toEqual({ value: 'help', candidates: [] });
		expect(completeCommand('so', CONTEXT)).toEqual({ value: 'sound ', candidates: [] });
		expect(completeCommand('c', CONTEXT)).toEqual({
			value: 'c',
			candidates: ['cd', 'cat', 'contact', 'clear'],
		});
		expect(completeCommand('co', CONTEXT)).toEqual({ value: 'contact', candidates: [] });
	});

	it('completes the arguments of cd, cat and sound', () => {
		expect(completeCommand('cd sk', CONTEXT)).toEqual({ value: 'cd skills', candidates: [] });
		expect(completeCommand('cat a', CONTEXT)).toEqual({ value: 'cat alpha', candidates: [] });
		expect(completeCommand('cd pro', CONTEXT)).toEqual({
			value: 'cd projects',
			candidates: ['cd projects', 'cd projects/alpha', 'cd projects/beta'],
		});
		expect(completeCommand('sound o', CONTEXT)).toEqual({
			value: 'sound o',
			candidates: ['sound on', 'sound off'],
		});
	});

	it('returns null when nothing extends the input', () => {
		expect(completeCommand('', CONTEXT)).toBeNull();
		expect(completeCommand('zz', CONTEXT)).toBeNull();
		expect(completeCommand('help', CONTEXT)).toBeNull();
		expect(completeCommand('ls x', CONTEXT)).toBeNull();
	});
});
