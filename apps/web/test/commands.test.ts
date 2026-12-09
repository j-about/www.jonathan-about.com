import { describe, expect, it } from 'vitest';
import { formatMonth } from '../app/lib/dates.ts';
import { pageCommand, projectCommand, unknownCommand } from '../app/lib/routes.ts';
import { editDistance, MAX_SUGGESTIONS, suggestCommands } from '../app/lib/suggestions.ts';
import { loggablePath } from '../app/server/log.server.ts';
import { parseRevalidationNotice } from '../app/server/resources.server.ts';
import { matchResource } from '../app/server/site.server.ts';

const CANDIDATES = [
	{ name: 'whoami', command: 'whoami', path: '/' },
	{ name: 'skills', command: 'cd skills', path: '/skills' },
	{ name: 'projects', command: 'cd projects', path: '/projects' },
	{ name: 'education', command: 'cd education', path: '/education' },
	{ name: 'contact', command: 'contact', path: '/contact' },
	{ name: 'suretbon', command: 'cat suretbon', path: '/projects/suretbon' },
];

const FALLBACK = [{ command: 'whoami', path: '/' }];

describe('suggestCommands', () => {
	it('measures edit distances', () => {
		expect(editDistance('skills', 'skils')).toBe(1);
		expect(editDistance('', 'abc')).toBe(3);
		expect(editDistance('kitten', 'sitting')).toBe(3);
	});

	it('suggests the closest commands first', () => {
		expect(suggestCommands('skils', CANDIDATES, FALLBACK)).toEqual([
			{ command: 'cd skills', path: '/skills' },
		]);
		expect(suggestCommands('cd projet', CANDIDATES, FALLBACK)[0]).toEqual({
			command: 'cd projects',
			path: '/projects',
		});
		expect(suggestCommands('projects/suretbn', CANDIDATES, FALLBACK)).toContainEqual({
			command: 'cat suretbon',
			path: '/projects/suretbon',
		});
	});

	it('suggests the page named by the first segment of a deeper path', () => {
		expect(suggestCommands('skills/backend', CANDIDATES, FALLBACK)).toEqual([
			{ command: 'cd skills', path: '/skills' },
		]);
	});

	it('returns at most three suggestions', () => {
		expect(suggestCommands('c', CANDIDATES, FALLBACK).length).toBeLessThanOrEqual(MAX_SUGGESTIONS);
	});

	it('falls back to the menu when nothing is close', () => {
		expect(suggestCommands('zzzzzzzz', CANDIDATES, FALLBACK)).toEqual(FALLBACK);
		expect(suggestCommands('', CANDIDATES, FALLBACK)).toEqual(FALLBACK);
	});
});

describe('commands', () => {
	it('types built-in commands as is and changes directory otherwise', () => {
		expect(pageCommand('whoami')).toBe('whoami');
		expect(pageCommand('legal')).toBe('legal');
		expect(pageCommand('skills')).toBe('cd skills');
		expect(projectCommand('alpha')).toBe('cat alpha');
	});

	it('shows an unknown path as the typed command', () => {
		expect(unknownCommand('/nope')).toBe('nope');
		expect(unknownCommand('/projects/nope/')).toBe('projects/nope');
		expect(unknownCommand('/caf%C3%A9')).toBe('café');
		expect(unknownCommand('/%E0%A4%A')).toBe('%E0%A4%A');
	});

	it('formats months', () => {
		expect(formatMonth('2024-10')).toBe('Oct 2024');
		expect(formatMonth('2024-13')).toBe('2024-13');
	});
});

describe('parseRevalidationNotice', () => {
	it('reads the event and collection of the Directus flow', () => {
		expect(parseRevalidationNotice('{"event":"items.update","collection":"projects"}')).toEqual({
			event: 'items.update',
			collection: 'projects',
		});
		expect(parseRevalidationNotice('')).toEqual({ event: null, collection: null });
	});

	it('ignores unexpected values and rejects bodies that are not JSON objects', () => {
		expect(parseRevalidationNotice('{"event":"<script>","collection":42}')).toEqual({
			event: null,
			collection: null,
		});
		expect(parseRevalidationNotice('[1]')).toBeNull();
		expect(parseRevalidationNotice('not json')).toBeNull();
	});
});

describe('loggablePath', () => {
	const token = 'c'.repeat(64);

	it('never logs the preview token', () => {
		expect(loggablePath(`/api/preview/${token}/projects`)).toBe('/api/preview/[token]/projects');
		expect(loggablePath(`/api/preview/${token}`)).toBe('/api/preview/[token]');
		expect(loggablePath('/skills')).toBe('/skills');
		expect(loggablePath('/api/previews/x')).toBe('/api/previews/x');
	});

	it('hides the token in every form of the path the preview route accepts', () => {
		const encoded = [...token].map((character) => `%${character.charCodeAt(0).toString(16)}`);
		for (const path of [
			`/API/preview/${token}/projects`,
			`/api/PREVIEW/${token}/projects`,
			`/./api/preview/${token}/projects`,
			`/%2e/api/preview/${token}/projects`,
			`/api/x/../preview/${token}/projects`,
			`/api/%70review/${token}/projects`,
			`/api/preview/${encoded.join('')}/projects`,
			`//api//preview/${token}/projects`,
		]) {
			expect(matchResource(new URL(`http://localhost${path}`).pathname, 'GET') !== null).toBe(
				!path.startsWith('//'),
			);
			expect(loggablePath(path), path).toBe('/api/preview/[token]/projects');
		}
	});

	it('hides a token repeated in the target path', () => {
		expect(loggablePath(`/api/preview/${token}/api/preview/${token}/x`)).toBe(
			'/api/preview/[token]/api/preview/[token]/x',
		);
	});
});
