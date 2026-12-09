import type { Education, Project } from '@jonathan-about/shared/content';
import { describe, expect, it } from 'vitest';
import {
	memoiseReader,
	toContactLinks,
	toEducation,
	toLegalSections,
	toMediaFile,
	toPageEntries,
	toProjects,
	toSkillGroups,
} from '../app/server/content.server.ts';
import { createLogger } from '../app/server/log.server.ts';
import { LAYOUT, type RecordedLog, recordingLogger } from './fixtures.ts';

function project(id: number, slug: string, overrides: Partial<Project> = {}): Project {
	return {
		id,
		sort: id,
		title: `Project ${id}`,
		slug,
		description: '',
		website_url: null,
		github_url: null,
		ascii_logo: null,
		seo_title: '',
		seo_description: '',
		...overrides,
	};
}

function education(id: number, sort: number | null, start: string, end: string | null): Education {
	return {
		id,
		sort,
		school: `School ${id}`,
		degree: 'Degree',
		field_of_study: 'Field',
		start_month: start,
		end_month: end,
	};
}

describe('content validation', () => {
	it('leaves out projects with an invalid slug, logged by ID only', () => {
		const records: RecordedLog[] = [];
		const projects = toProjects(
			[project(2, 'beta'), project(1, '../admin'), project(3, 'alpha-tool')],
			recordingLogger(records),
		);
		expect(projects.map((entry) => entry.slug)).toEqual(['beta', 'alpha-tool']);
		expect(records).toEqual([
			{
				level: 'warn',
				message: 'Project with an invalid slug ignored',
				fields: { collection: 'projects', id: 1 },
			},
		]);
	});

	it('drops project links that fail their policy', () => {
		const [entry] = toProjects(
			[
				project(1, 'alpha', {
					website_url: 'javascript:alert(1)',
					github_url: 'https://gitlab.com/x',
				}),
			],
			recordingLogger(),
		);
		expect(entry?.website).toBeNull();
		expect(entry?.github).toBeNull();
	});

	it('leaves out contact links with an unsafe URL', () => {
		const links = toContactLinks(
			[
				{ id: 1, sort: 1, label: 'Site', url: 'https://example.com' },
				{ id: 2, sort: 2, label: 'Bad', url: 'data:text/html,x' },
				{ id: 3, sort: 3, label: 'Phone', url: 'tel:+33123456789' },
			],
			recordingLogger(),
		);
		expect(links.map((link) => link.label)).toEqual(['Site', 'Phone']);
	});

	it('orders education as the Studio list does, by sort then ID, whatever the dates', () => {
		const entries = toEducation(
			[
				education(1, 3, '2024-10', null),
				education(2, null, '2025-01', null),
				education(3, 1, '2015-09', '2017-06'),
				education(4, 2, '2020-01', '2020-06'),
				education(5, 2, '2019-01', '2019-06'),
				education(6, 0, '2020-13', null),
			],
			recordingLogger(),
		);
		expect(entries.map((entry) => entry.id)).toEqual([3, 4, 5, 1, 2]);
	});

	it('keeps the first legal section of each slug', () => {
		const sections = toLegalSections(
			[
				{ id: 1, sort: 1, title: 'A', slug: 'privacy', body: 'x' },
				{ id: 2, sort: 2, title: 'B', slug: 'privacy', body: 'y' },
				{ id: 3, sort: 3, title: 'C', slug: 'Not A Slug', body: 'z' },
			],
			recordingLogger(),
		);
		expect(sections.map((section) => section.id)).toEqual([1]);
	});

	it('keeps known routes only, once each, in menu order', () => {
		const pages = toPageEntries([
			{
				id: 2,
				sort: 2,
				route: '/skills',
				command_label: 'skills',
				show_in_menu: true,
				seo_title: '',
				seo_description: '',
				share_image: null,
			},
			{
				id: 1,
				sort: 1,
				route: '/',
				command_label: 'whoami',
				show_in_menu: true,
				seo_title: '',
				seo_description: '',
				share_image: {
					id: 'f',
					modified_on: null,
					uploaded_on: '2024-01-01T00:00:00Z',
				},
			},
			{
				id: 3,
				sort: 3,
				route: '/admin',
				command_label: 'admin',
				show_in_menu: true,
				seo_title: '',
				seo_description: '',
				share_image: null,
			},
		]);
		expect(pages.map((page) => page.route)).toEqual(['/', '/skills']);
		expect(pages[0]?.shareImage).toEqual({
			id: 'f',
			version: Date.parse('2024-01-01T00:00:00Z').toString(36),
		});
	});

	it('joins skills to their groups in order', () => {
		const groups = toSkillGroups(
			[
				{ id: 2, sort: 2, category: 'Tools', matrix_alias: 'Construct' },
				{ id: 1, sort: 1, category: 'Languages', matrix_alias: '' },
			],
			[
				{ id: 3, sort: 2, name: 'Python', skill_group: 1 },
				{ id: 1, sort: 1, name: 'Docker', skill_group: 2 },
				{ id: 2, sort: 1, name: 'TypeScript', skill_group: 1 },
			],
		);
		expect(groups).toEqual([
			{
				id: 1,
				category: 'Languages',
				matrixAlias: '',
				skills: [
					{ id: 2, name: 'TypeScript' },
					{ id: 3, name: 'Python' },
				],
			},
			{ id: 2, category: 'Tools', matrixAlias: 'Construct', skills: [{ id: 1, name: 'Docker' }] },
		]);
	});

	it('reads a file relation without a timestamp as no file', () => {
		expect(toMediaFile('f')).toBeNull();
		expect(toMediaFile({ id: 'f', modified_on: null, uploaded_on: null })).toBeNull();
		expect(toMediaFile(null)).toBeNull();
	});
});

describe('memoiseReader', () => {
	it('reads each resource once per request', async () => {
		let reads = 0;
		const reader = memoiseReader({
			layout: () => {
				reads += 1;
				return Promise.resolve(LAYOUT);
			},
			skillGroups: () => Promise.resolve([]),
			projects: () => Promise.resolve([]),
			education: () => Promise.resolve([]),
			contactLinks: () => Promise.resolve([]),
			legalSections: () => Promise.resolve([]),
		});
		await Promise.all([reader.layout(), reader.layout()]);
		await reader.layout();
		expect(reads).toBe(1);
	});
});

describe('createLogger', () => {
	it('writes one JSON object per line with level, time, msg and the fields', () => {
		const lines: string[] = [];
		const logger = createLogger({
			fields: { component: 'web' },
			write: (line) => lines.push(line),
			now: () => 1_700_000_000_000,
		}).child({ module: 'http' });
		logger.debug('hidden');
		logger.info('Request', { status: 200 });
		expect(lines).toEqual([
			`${JSON.stringify({ level: 30, time: 1_700_000_000_000, component: 'web', module: 'http', status: 200, msg: 'Request' })}\n`,
		]);
	});
});
