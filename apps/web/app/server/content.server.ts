/**
 * Content of the website: Directus queries, validation and caching.
 *
 * Each resource is loaded with one or a few SDK requests, validated and
 * normalised into the types of `app/lib/content.ts`, then cached in a cell of
 * the content cache. Content is untrusted: URLs are validated against the
 * policy of their field, Markdown is parsed into the safe subset, slugs,
 * months, page routes and tracking IDs are checked against the patterns of
 * the content model. What fails validation is dropped and logged as a
 * warning, never by value:
 *
 * - by collection and item ID, an item left out: a project or a legal
 *   section whose slug is invalid (or, for a legal section, repeated), an
 *   education entry whose month is invalid, a page whose route is unknown
 *   or repeated;
 * - by collection, item ID and field: a contact link whose URL is refused
 *   (the item is left out), a project's invalid website or GitHub link (the
 *   project keeps its other fields), an invalid tracking ID (tracking is
 *   off), and a Markdown field with links whose URL is refused (they keep
 *   only their text; the record counts them);
 * - by collection, with their count: the invalid lines of the extra CSP
 *   origins.
 *
 * Invalid intro settings are logged by `toIntroContent`
 * (`app/server/intro.server.ts`).
 */

import { readItems, readSingleton } from '@directus/sdk';
import type {
	ContactLink,
	Education,
	LegalSection,
	Page,
	Profile,
	Project,
	SiteSettings,
	Skill,
	SkillGroup,
} from '@jonathan-about/shared/content';
import type {
	ContactLinkContent,
	EducationContent,
	InterfaceLabels,
	LayoutContent,
	LegalSectionContent,
	MediaFile,
	PageEntry,
	ProfileContent,
	ProjectContent,
	SiteContent,
	SkillGroupContent,
	TrackingIds,
} from '../lib/content.ts';
import { LINK_POLICIES, type SafeLink, toGithubLink, toSafeLink } from '../lib/links.ts';
import type { SafeMarkdown } from '../lib/markdown.ts';
import { isPageRoute } from '../lib/routes.ts';
import { type CacheCell, ContentCache } from './cache.server.ts';
import { parseExtraOrigins } from './csp.server.ts';
import type { DirectusGateway } from './directus.server.ts';
import { ContentUnavailableError, DirectusRequestError } from './errors.server.ts';
import { toIntroContent } from './intro.server.ts';
import type { Logger } from './log.server.ts';
import { parseSafeMarkdown } from './markdown.server.ts';
import { mediaVersion } from './media.server.ts';

/** Reads every resource of the website. */
export interface ContentReader {
	layout(): Promise<LayoutContent>;
	skillGroups(): Promise<readonly SkillGroupContent[]>;
	projects(): Promise<readonly ProjectContent[]>;
	education(): Promise<readonly EducationContent[]>;
	contactLinks(): Promise<readonly ContactLinkContent[]>;
	legalSections(): Promise<readonly LegalSectionContent[]>;
}

export interface ContentService {
	/** Reader through the cache, or straight from Directus in preview mode. */
	reader(preview: boolean): ContentReader;
	/** Marks every cached resource as invalid (revalidation webhook). */
	invalidate(): void;
}

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MONTH = /^[0-9]{4}-(0[1-9]|1[0-2])$/;
const GTM_CONTAINER_ID = /^GTM-[A-Z0-9]{4,12}$/;
const COOKIEBOT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const FILE_FIELDS = ['id', 'modified_on', 'uploaded_on'] as const;

/** A file relation: its ID, or the file read with `FILE_FIELDS`. */
type FileRelation =
	| string
	| {
			readonly id: string;
			readonly modified_on: string | null;
			readonly uploaded_on: string | null;
	  }
	| null;

/** `site_settings` as read: every field, the share image with `FILE_FIELDS`. */
export type SiteSettingsRow = Omit<SiteSettings, 'default_share_image'> & {
	readonly default_share_image: FileRelation;
};

/** `pages` as read: every field, the share image with `FILE_FIELDS`. */
export type PageRow = Omit<Page, 'share_image'> & { readonly share_image: FileRelation };

export type SkillGroupRow = Pick<SkillGroup, 'id' | 'sort' | 'category' | 'matrix_alias'>;

export type SkillRow = Pick<Skill, 'id' | 'sort' | 'name' | 'skill_group'>;

function text(value: unknown): string {
	return typeof value === 'string' ? value : '';
}

function optionalText(value: unknown): string | null {
	return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function bySortThenId(
	left: { readonly sort: number | null; readonly id: number },
	right: { readonly sort: number | null; readonly id: number },
): number {
	const leftSort = left.sort ?? Number.MAX_SAFE_INTEGER;
	const rightSort = right.sort ?? Number.MAX_SAFE_INTEGER;
	return leftSort === rightSort ? left.id - right.id : leftSort - rightSort;
}

/** `MediaFile` of a file relation read with `FILE_FIELDS`, or `null`. */
export function toMediaFile(value: unknown): MediaFile | null {
	if (typeof value !== 'object' || value === null) {
		return null;
	}
	const id = 'id' in value ? value.id : undefined;
	const modifiedOn = 'modified_on' in value ? optionalText(value.modified_on) : null;
	const uploadedOn = 'uploaded_on' in value ? optionalText(value.uploaded_on) : null;
	if (typeof id !== 'string') {
		return null;
	}
	const version = mediaVersion(modifiedOn, uploadedOn);
	return version === null ? null : { id, version };
}

/**
 * The tracking IDs of the settings; `null`, which turns tracking off, unless
 * both are set and valid. An ID that is set but fails its pattern is logged.
 */
export function trackingIds(
	settings: Pick<SiteSettingsRow, 'id' | 'gtm_container_id' | 'cookiebot_id'>,
	logger: Logger,
): TrackingIds | null {
	const valid = (field: 'gtm_container_id' | 'cookiebot_id', pattern: RegExp): string | null => {
		const value = optionalText(settings[field])?.trim() ?? null;
		if (value === null || pattern.test(value)) {
			return value;
		}
		logger.warn('Tracking ID with an invalid format ignored', {
			collection: 'site_settings',
			id: settings.id,
			field,
		});
		return null;
	};
	const gtmContainerId = valid('gtm_container_id', GTM_CONTAINER_ID);
	const cookiebotId = valid('cookiebot_id', COOKIEBOT_ID);
	return gtmContainerId === null || cookiebotId === null ? null : { gtmContainerId, cookiebotId };
}

function interfaceLabels(settings: SiteSettingsRow): InterfaceLabels {
	return {
		gateConnect: text(settings.ui_gate_connect),
		skipIntro: text(settings.ui_skip_intro),
		skipLink: text(settings.ui_skip_link),
		screenAnnouncement: text(settings.ui_screen_announcement),
		previous: text(settings.ui_previous),
		next: text(settings.ui_next),
		sound: text(settings.ui_sound),
		soundOn: text(settings.ui_sound_on),
		soundOff: text(settings.ui_sound_off),
		replay: text(settings.ui_replay),
		replayUnavailable: text(settings.ui_replay_unavailable),
		legal: text(settings.ui_legal),
		cookieSettings: text(settings.ui_cookie_settings),
		ongoing: text(settings.ui_ongoing),
		commandPlaceholder: text(settings.ui_command_placeholder),
		help: text(settings.ui_help),
		notFound: text(settings.ui_not_found),
		suggestions: text(settings.ui_suggestions),
	};
}

export function toSiteContent(settings: SiteSettingsRow, logger: Logger): SiteContent {
	const { origins, rejected } = parseExtraOrigins(optionalText(settings.csp_extra_origins));
	if (rejected > 0) {
		logger.warn('Invalid CSP origins ignored', { collection: 'site_settings', rejected });
	}
	return {
		id: settings.id,
		name: text(settings.site_name),
		defaultTitle: text(settings.default_title),
		defaultDescription: text(settings.default_description),
		defaultShareImage: toMediaFile(settings.default_share_image),
		xCreator: text(settings.x_creator),
		tracking: trackingIds(settings, logger),
		cspExtraOrigins: origins,
		labels: interfaceLabels(settings),
		commandHelp: Array.isArray(settings.ui_command_help)
			? settings.ui_command_help.filter(
					(entry) => typeof entry.command === 'string' && typeof entry.description === 'string',
				)
			: [],
	};
}

export function toProfileContent(profile: Profile): ProfileContent {
	return {
		id: profile.id,
		fullName: text(profile.full_name),
		jobTitle: text(profile.job_title),
		expertise: Array.isArray(profile.expertise)
			? profile.expertise.map((entry) => text(entry.label)).filter((label) => label !== '')
			: [],
		phone: text(profile.phone),
		email: text(profile.email),
	};
}

export function toPageEntries(pages: readonly PageRow[], logger: Logger): PageEntry[] {
	const seen = new Set<string>();
	return [...pages]
		.sort(bySortThenId)
		.filter((page) => {
			if (!isPageRoute(page.route) || seen.has(page.route)) {
				logger.warn('Page with an unknown or repeated route ignored', {
					collection: 'pages',
					id: page.id,
				});
				return false;
			}
			seen.add(page.route);
			return true;
		})
		.map((page) => ({
			id: page.id,
			route: page.route,
			command: text(page.command_label),
			showInMenu: page.show_in_menu === true,
			seoTitle: text(page.seo_title),
			seoDescription: text(page.seo_description),
			shareImage: toMediaFile(page.share_image),
		}));
}

/** Groups in order, each with its skills in order; `skills` are read with their group's ID. */
export function toSkillGroups(
	groups: readonly SkillGroupRow[],
	skills: readonly SkillRow[],
): SkillGroupContent[] {
	const groupOf = (skill: SkillRow): number =>
		typeof skill.skill_group === 'number' ? skill.skill_group : skill.skill_group.id;
	return [...groups].sort(bySortThenId).map((group) => ({
		id: group.id,
		category: text(group.category),
		matrixAlias: text(group.matrix_alias),
		skills: skills
			.filter((skill) => groupOf(skill) === group.id)
			.sort(bySortThenId)
			.map((skill) => ({ id: skill.id, name: text(skill.name) }))
			.filter((skill) => skill.name !== ''),
	}));
}

/** A field of an item, as validation failures are logged: never its value. */
interface FieldReference {
	readonly collection: string;
	readonly id: number;
	readonly field: string;
}

/** Parses a Markdown field; logs how many of its links the link policy refused. */
function markdownField(value: string, reference: FieldReference, logger: Logger): SafeMarkdown {
	const { document, refusedLinks } = parseSafeMarkdown(value);
	if (refusedLinks > 0) {
		logger.warn('Markdown links with an invalid URL ignored', {
			...reference,
			rejected: refusedLinks,
		});
	}
	return document;
}

/** The link of an optional URL field of a project; `null` when it is empty, or invalid (logged). */
function projectLink(
	value: string | null,
	toLink: (value: string) => SafeLink | null,
	reference: FieldReference,
	logger: Logger,
): SafeLink | null {
	if (value === null) {
		return null;
	}
	const link = toLink(value);
	if (link === null) {
		logger.warn('Project link with an invalid URL ignored', { ...reference });
	}
	return link;
}

export function toProjects(projects: readonly Project[], logger: Logger): ProjectContent[] {
	return [...projects].sort(bySortThenId).flatMap((project) => {
		if (!SLUG.test(project.slug)) {
			logger.warn('Project with an invalid slug ignored', {
				collection: 'projects',
				id: project.id,
			});
			return [];
		}
		const field = (name: string): FieldReference => ({
			collection: 'projects',
			id: project.id,
			field: name,
		});
		return [
			{
				id: project.id,
				slug: project.slug,
				title: text(project.title),
				description: markdownField(text(project.description), field('description'), logger),
				website: projectLink(
					optionalText(project.website_url),
					(url) => toSafeLink(url, LINK_POLICIES.website),
					field('website_url'),
					logger,
				),
				github: projectLink(
					optionalText(project.github_url),
					toGithubLink,
					field('github_url'),
					logger,
				),
				asciiLogo: optionalText(project.ascii_logo),
				seoTitle: text(project.seo_title),
				seoDescription: text(project.seo_description),
			},
		];
	});
}

/** In the order of the Studio list, like the other lists. */
export function toEducation(entries: readonly Education[], logger: Logger): EducationContent[] {
	return [...entries].sort(bySortThenId).flatMap((entry) => {
		const endMonth = optionalText(entry.end_month);
		if (!MONTH.test(entry.start_month) || (endMonth !== null && !MONTH.test(endMonth))) {
			logger.warn('Education entry with an invalid month ignored', {
				collection: 'education',
				id: entry.id,
			});
			return [];
		}
		return [
			{
				id: entry.id,
				school: text(entry.school),
				degree: text(entry.degree),
				fieldOfStudy: text(entry.field_of_study),
				startMonth: entry.start_month,
				endMonth,
			},
		];
	});
}

export function toContactLinks(
	links: readonly ContactLink[],
	logger: Logger,
): ContactLinkContent[] {
	return [...links].sort(bySortThenId).flatMap((entry) => {
		const link = toSafeLink(text(entry.url), LINK_POLICIES.contact);
		if (link === null) {
			logger.warn('Contact link with an invalid URL ignored', {
				collection: 'contact_links',
				id: entry.id,
				field: 'url',
			});
			return [];
		}
		return [{ id: entry.id, label: text(entry.label), link }];
	});
}

export function toLegalSections(
	sections: readonly LegalSection[],
	logger: Logger,
): LegalSectionContent[] {
	const seen = new Set<string>();
	return [...sections].sort(bySortThenId).flatMap((section) => {
		if (!SLUG.test(section.slug) || seen.has(section.slug)) {
			logger.warn('Legal section with an invalid slug ignored', {
				collection: 'legal_sections',
				id: section.id,
			});
			return [];
		}
		seen.add(section.slug);
		return [
			{
				id: section.id,
				slug: section.slug,
				title: text(section.title),
				body: markdownField(
					text(section.body),
					{ collection: 'legal_sections', id: section.id, field: 'body' },
					logger,
				),
			},
		];
	});
}

/** Loaders of every resource, straight from Directus. */
export function createContentLoaders(gateway: DirectusGateway, logger: Logger) {
	return {
		async layout(): Promise<LayoutContent> {
			const [settings, profile, pages, intro] = await Promise.all([
				gateway.request(
					readSingleton('site_settings', {
						fields: ['*', { default_share_image: [...FILE_FIELDS] }],
					}),
				),
				gateway.request(readSingleton('profile', { fields: ['*'] })),
				gateway.request(
					readItems('pages', {
						fields: ['*', { share_image: [...FILE_FIELDS] }],
						limit: -1,
					}),
				),
				gateway.request(readSingleton('intro_settings', { fields: ['*'] })),
			]);
			const profileContent = toProfileContent(profile);
			return {
				site: toSiteContent(settings, logger),
				profile: profileContent,
				pages: toPageEntries(pages, logger),
				intro: toIntroContent(intro, profileContent, logger),
			};
		},
		async skillGroups(): Promise<SkillGroupContent[]> {
			const [groups, skills] = await Promise.all([
				gateway.request(
					readItems('skill_groups', {
						fields: ['id', 'sort', 'category', 'matrix_alias'],
						limit: -1,
					}),
				),
				gateway.request(
					readItems('skills', { fields: ['id', 'sort', 'name', 'skill_group'], limit: -1 }),
				),
			]);
			return toSkillGroups(groups, skills);
		},
		async projects(): Promise<ProjectContent[]> {
			const projects = await gateway.request(readItems('projects', { fields: ['*'], limit: -1 }));
			return toProjects(projects, logger);
		},
		async education(): Promise<EducationContent[]> {
			const entries = await gateway.request(readItems('education', { fields: ['*'], limit: -1 }));
			return toEducation(entries, logger);
		},
		async contactLinks(): Promise<ContactLinkContent[]> {
			const links = await gateway.request(readItems('contact_links', { fields: ['*'], limit: -1 }));
			return toContactLinks(links, logger);
		},
		async legalSections(): Promise<LegalSectionContent[]> {
			const sections = await gateway.request(
				readItems('legal_sections', { fields: ['*'], limit: -1 }),
			);
			return toLegalSections(sections, logger);
		},
	};
}

export interface ContentServiceOptions {
	readonly gateway: DirectusGateway;
	readonly logger: Logger;
	readonly maxAgeMs: number;
	readonly retryDelayMs: number;
	readonly now?: () => number;
}

/** Five minutes: age after which cached content is reloaded in the background. */
export const CONTENT_MAX_AGE_MS = 5 * 60 * 1000;

/** Time after a failed load during which requests do not wait for Directus again. */
export const CONTENT_RETRY_DELAY_MS = 5 * 1000;

export function createContentService(options: ContentServiceOptions): ContentService {
	const logger = options.logger.child({ module: 'content' });
	const loaders = createContentLoaders(options.gateway, logger);
	const cache = new ContentCache({
		maxAgeMs: options.maxAgeMs,
		retryDelayMs: options.retryDelayMs,
		...(options.now === undefined ? {} : { now: options.now }),
		onLoadError: (resource, error, servingStale) => {
			logger.warn(
				servingStale ? 'Content reload failed, serving cached content' : 'Content load failed',
				{
					resource,
					error: error instanceof Error ? error.message : String(error),
					status: error instanceof DirectusRequestError ? error.status : null,
				},
			);
		},
	});

	const cells = {
		layout: cache.cell('layout', loaders.layout),
		skillGroups: cache.cell('skill_groups', loaders.skillGroups),
		projects: cache.cell('projects', loaders.projects),
		education: cache.cell('education', loaders.education),
		contactLinks: cache.cell('contact_links', loaders.contactLinks),
		legalSections: cache.cell('legal_sections', loaders.legalSections),
	} satisfies ContentCells;

	const cached: ContentReader = {
		layout: () => cells.layout.read(),
		skillGroups: () => cells.skillGroups.read(),
		projects: () => cells.projects.read(),
		education: () => cells.education.read(),
		contactLinks: () => cells.contactLinks.read(),
		legalSections: () => cells.legalSections.read(),
	};

	return {
		reader(preview: boolean): ContentReader {
			return preview ? previewReader(cells, logger) : cached;
		},
		invalidate(): void {
			cache.invalidate();
		},
	};
}

/** One cache cell per resource of `ContentReader`. */
type ContentCells = {
	readonly [Key in keyof ContentReader]: CacheCell<Awaited<ReturnType<ContentReader[Key]>>>;
};

/** Loads straight from Directus; a failure is reported as unavailable content. */
function previewReader(cells: ContentCells, logger: Logger): ContentReader {
	const load = async <T>(cell: CacheCell<T>): Promise<T> => {
		try {
			return await cell.load();
		} catch (error) {
			logger.warn('Preview content load failed', {
				resource: cell.resource,
				error: error instanceof Error ? error.message : String(error),
			});
			throw new ContentUnavailableError(cell.resource, { cause: error });
		}
	};
	return {
		layout: () => load(cells.layout),
		skillGroups: () => load(cells.skillGroups),
		projects: () => load(cells.projects),
		education: () => load(cells.education),
		contactLinks: () => load(cells.contactLinks),
		legalSections: () => load(cells.legalSections),
	};
}

/** Wraps a reader so that each resource is read at most once per request. */
export function memoiseReader(reader: ContentReader): ContentReader {
	const memo = <T>(read: () => Promise<T>): (() => Promise<T>) => {
		let promise: Promise<T> | null = null;
		return () => {
			promise ??= read();
			return promise;
		};
	};
	return {
		layout: memo(() => reader.layout()),
		skillGroups: memo(() => reader.skillGroups()),
		projects: memo(() => reader.projects()),
		education: memo(() => reader.education()),
		contactLinks: memo(() => reader.contactLinks()),
		legalSections: memo(() => reader.legalSections()),
	};
}
