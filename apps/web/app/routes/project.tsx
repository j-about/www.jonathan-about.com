/**
 * `/projects/<slug>`: one project, opened with `cat <slug>`. An unknown slug
 * gets the 404 page.
 */

import type { ReactNode } from 'react';
import { ProjectOutput } from '../components/Outputs.tsx';
import { TerminalPage } from '../components/Terminal.tsx';
import { ignorePageParameter } from '../lib/revalidation.ts';
import { projectCommand } from '../lib/routes.ts';
import { seoMeta } from '../lib/seo.ts';
import { readContent, requestScope, throwNotFound } from '../server/pages.server.ts';
import { projectSeo } from '../server/seo.server.ts';
import type { Route } from './+types/project';

export async function loader({ context, params, request }: Route.LoaderArgs) {
	const scope = requestScope(context);
	const [layout, projects] = await Promise.all([
		readContent(scope.state.content.layout()),
		readContent(scope.state.content.projects()),
	]);
	const project = projects.find((entry) => entry.slug === params.slug);
	if (project === undefined) {
		return throwNotFound(scope, new URL(request.url).pathname);
	}
	return {
		command: projectCommand(project.slug),
		project,
		seo: projectSeo(
			{ siteUrl: scope.services.environment.siteUrl, layout, preview: scope.state.preview },
			project,
		),
	};
}

export const shouldRevalidate = ignorePageParameter;

export const meta: Route.MetaFunction = ({ loaderData }) => seoMeta(loaderData.seo);

export default function Project({ loaderData }: Route.ComponentProps): ReactNode {
	return (
		<TerminalPage command={loaderData.command}>
			<ProjectOutput project={loaderData.project} />
		</TerminalPage>
	);
}
