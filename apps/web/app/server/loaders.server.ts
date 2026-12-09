/**
 * Loaders of the layout and of each page of the route table (`app/routes.ts`).
 *
 * The layout loader reads what every page shares: labels, menu, tracking
 * IDs, intro and the commands of the command line. A page loader reads the
 * content of its page; it throws a `PageError` when the page cannot be
 * rendered (unknown project, missing page row, content unavailable).
 */

import type { TerminalCommands } from '../components/Terminal.tsx';
import type {
	ContactPageData,
	EducationPageData,
	HomePageData,
	LayoutData,
	LegalPageData,
	PageData,
	ProjectPageData,
	ProjectsPageData,
	SkillsPageData,
} from '../lib/route-data.ts';
import { projectCommand } from '../lib/routes.ts';
import { structuredData } from '../lib/seo.ts';
import type { RouteId } from '../routes.ts';
import { ContentUnavailableError } from './errors.server.ts';
import { pageBase, readContent, throwNotFound } from './pages.server.ts';
import type { RequestScope } from './scope.server.ts';
import { projectSeo } from './seo.server.ts';

export async function loadLayout(scope: RequestScope): Promise<LayoutData> {
	const layout = await readContent(scope.state.content.layout());
	let projects: TerminalCommands['projects'] = [];
	try {
		projects = (await scope.state.content.projects()).map(({ slug, title }) => ({ slug, title }));
	} catch (error) {
		if (!(error instanceof ContentUnavailableError)) {
			throw error;
		}
	}
	return {
		chrome: {
			labels: layout.site.labels,
			pages: layout.pages,
			tracking: layout.site.tracking,
		},
		commands: { projects, help: layout.site.commandHelp },
		intro: layout.intro,
		siteName: layout.site.name,
	};
}

/** The matched location: its path and its decoded parameters. */
export interface PageLocation {
	readonly pathname: string;
	readonly params: Readonly<Record<string, string | undefined>>;
}

async function home(scope: RequestScope): Promise<HomePageData> {
	const [layout, contactLinks] = await Promise.all([
		readContent(scope.state.content.layout()),
		readContent(scope.state.content.contactLinks()),
	]);
	const base = await pageBase(scope, '/', layout);
	return {
		route: 'home',
		...base,
		profile: layout.profile,
		structuredData: structuredData({
			siteUrl: scope.services.environment.siteUrl,
			siteName: layout.site.name,
			description: layout.site.defaultDescription,
			person: {
				name: layout.profile.fullName,
				jobTitle: layout.profile.jobTitle,
				knowsAbout: layout.profile.expertise,
				email: layout.profile.email,
				telephone: layout.profile.phone,
				sameAs: contactLinks.flatMap((entry) =>
					entry.link.kind === 'external' ? [entry.link.href] : [],
				),
			},
		}),
	};
}

async function skills(scope: RequestScope): Promise<SkillsPageData> {
	const [layout, groups] = await Promise.all([
		readContent(scope.state.content.layout()),
		readContent(scope.state.content.skillGroups()),
	]);
	return { route: 'skills', ...(await pageBase(scope, '/skills', layout)), groups };
}

async function projects(scope: RequestScope): Promise<ProjectsPageData> {
	const [layout, list] = await Promise.all([
		readContent(scope.state.content.layout()),
		readContent(scope.state.content.projects()),
	]);
	return { route: 'projects', ...(await pageBase(scope, '/projects', layout)), projects: list };
}

async function project(scope: RequestScope, location: PageLocation): Promise<ProjectPageData> {
	const [layout, list] = await Promise.all([
		readContent(scope.state.content.layout()),
		readContent(scope.state.content.projects()),
	]);
	const entry = list.find((candidate) => candidate.slug === location.params.slug);
	if (entry === undefined) {
		return throwNotFound(scope, location.pathname);
	}
	return {
		route: 'project',
		command: projectCommand(entry.slug),
		project: entry,
		seo: projectSeo(
			{ siteUrl: scope.services.environment.siteUrl, layout, preview: scope.state.preview },
			entry,
		),
	};
}

async function education(scope: RequestScope): Promise<EducationPageData> {
	const [layout, entries] = await Promise.all([
		readContent(scope.state.content.layout()),
		readContent(scope.state.content.education()),
	]);
	return {
		route: 'education',
		...(await pageBase(scope, '/education', layout)),
		entries,
		ongoing: layout.site.labels.ongoing,
	};
}

async function contact(scope: RequestScope): Promise<ContactPageData> {
	const [layout, links] = await Promise.all([
		readContent(scope.state.content.layout()),
		readContent(scope.state.content.contactLinks()),
	]);
	return { route: 'contact', ...(await pageBase(scope, '/contact', layout)), links };
}

async function legal(scope: RequestScope): Promise<LegalPageData> {
	const [layout, sections] = await Promise.all([
		readContent(scope.state.content.layout()),
		readContent(scope.state.content.legalSections()),
	]);
	return { route: 'legal', ...(await pageBase(scope, '/legal', layout)), sections };
}

/** Every path no page matches: the 404 "command not found" result. */
async function notFound(scope: RequestScope, location: PageLocation): Promise<never> {
	return throwNotFound(scope, location.pathname);
}

export type PageLoader = (scope: RequestScope, location: PageLocation) => Promise<PageData>;

export const PAGE_LOADERS: Readonly<Record<RouteId, PageLoader>> = {
	home,
	skills,
	projects,
	project,
	education,
	contact,
	legal,
	'not-found': notFound,
};
