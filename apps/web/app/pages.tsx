/**
 * The pages of the route table (`app/routes.ts`), rendered from the route
 * data of the location (`useRouteData()`).
 *
 * - `/`: the `whoami` output (name, job title, expertise) and the menu;
 * - `/skills`: the skill groups, category first with the Matrix alias as a
 *   secondary tag;
 * - `/projects`: the list of projects, each linking to its page;
 * - `/projects/<slug>`: one project, opened with `cat <slug>`;
 * - `/education`: education entries in the order of the Studio list, with
 *   their dates;
 * - `/contact`: the contact links; `https:` links are external;
 * - `/legal`: the legal sections, each with its own anchor
 *   (`/legal#<slug>`).
 *
 * A location whose result is not a page shows the 404 "command not found"
 * output with its suggestions, the 503 output or the 500 output.
 */

import type { ReactNode } from 'react';
import { Route, Routes, useLocation } from 'react-router';
import {
	ContactOutput,
	EducationOutput,
	ErrorOutput,
	HomeOutput,
	LegalOutput,
	NotFoundOutput,
	ProjectOutput,
	ProjectsOutput,
	SkillsOutput,
	UnavailableOutput,
} from './components/Outputs.tsx';
import { TerminalPage } from './components/Terminal.tsx';
import type { PageData, RouteData } from './lib/route-data.ts';
import { useRouteData } from './lib/route-data-context.tsx';
import { unknownCommand } from './lib/routes.ts';
import { ROUTES, type RouteId } from './routes.ts';

function PageOutput({ data }: { readonly data: PageData }): ReactNode {
	switch (data.route) {
		case 'home':
			return <HomeOutput profile={data.profile} />;
		case 'skills':
			return <SkillsOutput title={data.title} groups={data.groups} />;
		case 'projects':
			return <ProjectsOutput title={data.title} projects={data.projects} />;
		case 'project':
			return <ProjectOutput project={data.project} />;
		case 'education':
			return <EducationOutput title={data.title} entries={data.entries} ongoing={data.ongoing} />;
		case 'contact':
			return <ContactOutput title={data.title} links={data.links} />;
		case 'legal':
			return <LegalOutput title={data.title} sections={data.sections} />;
	}
}

/** The 500 output, on the prompt line of the requested path. */
export function ErrorPage(): ReactNode {
	const location = useLocation();
	return (
		<TerminalPage command={unknownCommand(location.pathname)}>
			<ErrorOutput />
		</TerminalPage>
	);
}

function ResultPage({
	route,
	data,
}: {
	readonly route: RouteId;
	readonly data: RouteData;
}): ReactNode {
	const location = useLocation();
	const { layout, page } = data;
	switch (page.kind) {
		case 'page':
			return page.data.route === route ? (
				<TerminalPage command={page.data.command}>
					<PageOutput data={page.data} />
				</TerminalPage>
			) : (
				<ErrorPage />
			);
		case 'not-found':
			return layout === null ? (
				<ErrorPage />
			) : (
				<TerminalPage command={page.command}>
					<NotFoundOutput
						command={page.command}
						labels={layout.chrome.labels}
						suggestions={page.suggestions}
					/>
				</TerminalPage>
			);
		case 'unavailable':
			return (
				<TerminalPage command={unknownCommand(location.pathname)}>
					<UnavailableOutput />
				</TerminalPage>
			);
		case 'error':
			return <ErrorPage />;
	}
}

function RoutePage({ route }: { readonly route: RouteId }): ReactNode {
	return <ResultPage route={route} data={useRouteData()} />;
}

export function PageRoutes(): ReactNode {
	return (
		<Routes>
			{ROUTES.map((route) => (
				<Route key={route.id} path={route.path} element={<RoutePage route={route.id} />} />
			))}
		</Routes>
	);
}
