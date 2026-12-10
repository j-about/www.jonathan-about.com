/**
 * Content of the unit and component tests, in the shape the loaders return.
 */

import type {
	ContactLinkContent,
	EducationContent,
	InterfaceLabels,
	LayoutContent,
	LegalSectionContent,
	PageEntry,
	ProjectContent,
	SkillGroupContent,
} from '../app/lib/content.ts';
import type { ContentReader } from '../app/server/content.server.ts';
import type { DirectusGateway } from '../app/server/directus.server.ts';
import type { Logger } from '../app/server/log.server.ts';
import { parseSafeMarkdown } from '../app/server/markdown.server.ts';
import type { ServerServices } from '../app/server/scope.server.ts';

export const SHARE_IMAGE = { id: '0b5e5c1a-58f4-4a83-9d1b-6f0f8f3b2d10', version: 'lx1k2a3b' };
export const PROJECTS_IMAGE = { id: '6c1f0e2d-7b4a-4c9e-8a3d-2e5f1b0c9d87', version: 'm0abc123' };

export const LABELS: InterfaceLabels = {
	gateConnect: 'connect',
	skipIntro: 'skip intro',
	skipLink: 'Skip to content',
	screenAnnouncement: 'Part {position} of {count}',
	previous: 'previous',
	next: 'next',
	sound: 'audio',
	soundOn: 'enabled',
	soundOff: 'disabled',
	replay: 'replay',
	replayUnavailable: 'no intro to play',
	legal: 'legal',
	cookieSettings: 'cookies',
	ongoing: 'today',
	commandPlaceholder: 'type a command',
	help: 'commands',
	notFound: 'command not found',
	suggestions: 'Did you mean:',
};

function page(
	id: number,
	route: string,
	command: string,
	overrides: Partial<PageEntry> = {},
): PageEntry {
	return {
		id,
		route,
		command,
		showInMenu: route !== '/legal',
		seoTitle: '',
		seoDescription: '',
		shareImage: null,
		...overrides,
	};
}

export const PAGES: readonly PageEntry[] = [
	page(1, '/', 'whoami', { seoTitle: 'Jane Doe', seoDescription: 'Engineer.' }),
	page(2, '/skills', 'skills'),
	page(3, '/projects', 'projects', { shareImage: PROJECTS_IMAGE }),
	page(4, '/education', 'education'),
	page(5, '/contact', 'contact'),
	page(6, '/legal', 'legal'),
];

export const LAYOUT: LayoutContent = {
	site: {
		id: 1,
		name: 'Jane Doe',
		defaultTitle: 'Jane Doe | Engineer',
		defaultDescription: 'Portfolio of Jane Doe.',
		defaultShareImage: SHARE_IMAGE,
		xCreator: '@janedoe',
		tracking: null,
		cspExtraOrigins: [],
		labels: LABELS,
		commandHelp: [],
	},
	profile: {
		id: 1,
		fullName: 'Jane Doe',
		jobTitle: 'Software Engineer',
		expertise: ['Data Engineering', 'Web Development'],
		phone: '+33123456789',
		email: 'jane@example.com',
	},
	pages: PAGES,
	intro: null,
};

export const SKILL_GROUPS: readonly SkillGroupContent[] = [
	{
		id: 1,
		category: 'Languages',
		matrixAlias: 'Lingua',
		skills: [
			{ id: 1, name: 'TypeScript' },
			{ id: 2, name: 'Python' },
		],
	},
	{ id: 2, category: 'Tools', matrixAlias: '', skills: [{ id: 3, name: 'Docker' }] },
];

export const PROJECTS: readonly ProjectContent[] = [
	{
		id: 1,
		slug: 'alpha',
		title: 'Alpha',
		description: parseSafeMarkdown('First project.\n\nMore about **Alpha**.').document,
		website: { href: 'https://alpha.example.com/', kind: 'external' },
		github: { href: 'https://github.com/jane/alpha', kind: 'external' },
		asciiLogo: ' /\\ \n/--\\\n',
		seoTitle: '',
		seoDescription: 'Alpha project.',
	},
	{
		id: 2,
		slug: 'beta-tool',
		title: 'Beta',
		description: parseSafeMarkdown('').document,
		website: null,
		github: null,
		asciiLogo: null,
		seoTitle: 'Beta | Jane Doe',
		seoDescription: '',
	},
];

export const EDUCATION: readonly EducationContent[] = [
	{
		id: 2,
		school: 'Night School',
		degree: 'Certificate',
		fieldOfStudy: 'Machine Learning',
		startMonth: '2024-10',
		endMonth: null,
	},
	{
		id: 1,
		school: 'University',
		degree: 'Master',
		fieldOfStudy: 'Computer Science',
		startMonth: '2015-09',
		endMonth: '2017-06',
	},
];

export const CONTACT_LINKS: readonly ContactLinkContent[] = [
	{ id: 1, label: 'GitHub', link: { href: 'https://github.com/jane', kind: 'external' } },
	{ id: 2, label: 'Email', link: { href: 'mailto:jane@example.com', kind: 'mailto' } },
	{ id: 3, label: 'Phone', link: { href: 'tel:+33123456789', kind: 'tel' } },
];

export const LEGAL_SECTIONS: readonly LegalSectionContent[] = [
	{
		id: 1,
		slug: 'legal-notice',
		title: 'Legal notice',
		body: parseSafeMarkdown(
			'## Owner\n- Name: Jane Doe\n- Email: [jane@example.com](mailto:jane@example.com)',
		).document,
	},
	{
		id: 2,
		slug: 'privacy-policy',
		title: 'Privacy policy',
		body: parseSafeMarkdown('No personal data is collected.').document,
	},
	{
		id: 3,
		slug: 'terms-of-use',
		title: 'Terms of use',
		body: parseSafeMarkdown('See the [legal notice](#legal-notice).').document,
	},
];

export interface RecordedLog {
	readonly level: string;
	readonly message: string;
	readonly fields: Readonly<Record<string, unknown>>;
}

/** Logger that keeps its records in memory. */
export function recordingLogger(records: RecordedLog[] = []): Logger {
	const record =
		(level: string) =>
		(message: string, fields: Readonly<Record<string, unknown>> = {}): void => {
			records.push({ level, message, fields });
		};
	return {
		debug: record('debug'),
		info: record('info'),
		warn: record('warn'),
		error: record('error'),
		child: () => recordingLogger(records),
	};
}

export const DIRECTUS_TOKEN = 'd'.repeat(64);
export const REVALIDATE_TOKEN = 'a'.repeat(64);
export const PREVIEW_TOKEN = 'b'.repeat(64);

/** Content reader of every fixture above. */
export const READER: ContentReader = {
	layout: async () => LAYOUT,
	skillGroups: async () => SKILL_GROUPS,
	projects: async () => PROJECTS,
	education: async () => EDUCATION,
	contactLinks: async () => CONTACT_LINKS,
	legalSections: async () => LEGAL_SECTIONS,
};

export interface TestServicesOptions {
	/** Content of each request, read when the request starts. */
	readonly reader: () => ContentReader;
	readonly logs: RecordedLog[];
	readonly fetchAsset?: DirectusGateway['fetchAsset'];
}

/** Services of the site on `https://www.example.com`, with a Directus that is never called. */
export function testServices(options: TestServicesOptions): ServerServices {
	return {
		environment: {
			nodeEnv: 'test',
			port: 0,
			siteUrl: 'https://www.example.com',
			directusInternalUrl: 'http://directus:8055',
			directusPublicUrl: 'https://studio.example.com',
			directusToken: DIRECTUS_TOKEN,
			revalidateToken: REVALIDATE_TOKEN,
			previewToken: PREVIEW_TOKEN,
		},
		logger: recordingLogger(options.logs),
		content: { reader: options.reader, invalidate: () => {} },
		directus: {
			request: async () => {
				throw new Error('not used');
			},
			ping: async () => true,
			fetchAsset: options.fetchAsset ?? (async () => new Response(null, { status: 404 })),
		},
		now: Date.now,
	};
}
