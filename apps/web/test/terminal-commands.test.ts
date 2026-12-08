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
	notFound: LABELS.notFound,
	suggestions: LABELS.suggestions,
	currentPath: '/projects/alpha',
	soundEnabled: true,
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
				{ kind: 'help', command: 'help', description: 'list the commands' },
				{ kind: 'help', command: 'cd', description: 'open a page' },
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
		expect(runCommand('zzzzzzzz', CONTEXT)).toEqual({
			kind: 'print',
			lines: [{ kind: 'text', text: 'zzzzzzzz: command not found' }],
		});
		expect(runCommand('sound loud', CONTEXT).kind).toBe('print');
		expect(runCommand('clear now', CONTEXT).kind).toBe('print');
		expect(runCommand('cat gamma', CONTEXT).kind).toBe('print');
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
