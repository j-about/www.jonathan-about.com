/**
 * `/projects`: the list of projects, each linking to its page.
 */

import type { ReactNode } from 'react';
import { ProjectsOutput } from '../components/Outputs.tsx';
import { TerminalPage } from '../components/Terminal.tsx';
import { ignorePageParameter } from '../lib/revalidation.ts';
import { seoMeta } from '../lib/seo.ts';
import { pageBase, readContent, requestScope } from '../server/pages.server.ts';
import type { Route } from './+types/projects';

export async function loader({ context }: Route.LoaderArgs) {
	const scope = requestScope(context);
	const [layout, projects] = await Promise.all([
		readContent(scope.state.content.layout()),
		readContent(scope.state.content.projects()),
	]);
	return { ...(await pageBase(scope, '/projects', layout)), projects };
}

export const shouldRevalidate = ignorePageParameter;

export const meta: Route.MetaFunction = ({ loaderData }) => seoMeta(loaderData.seo);

export default function Projects({ loaderData }: Route.ComponentProps): ReactNode {
	return (
		<TerminalPage command={loaderData.command}>
			<ProjectsOutput title={loaderData.title} projects={loaderData.projects} />
		</TerminalPage>
	);
}
