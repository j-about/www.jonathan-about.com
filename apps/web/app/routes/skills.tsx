/**
 * `/skills`: the skill groups, category first with the Matrix alias as a
 * secondary tag.
 */

import type { ReactNode } from 'react';
import { SkillsOutput } from '../components/Outputs.tsx';
import { TerminalPage } from '../components/Terminal.tsx';
import { ignorePageParameter } from '../lib/revalidation.ts';
import { seoMeta } from '../lib/seo.ts';
import { pageBase, readContent, requestScope } from '../server/pages.server.ts';
import type { Route } from './+types/skills';

export async function loader({ context }: Route.LoaderArgs) {
	const scope = requestScope(context);
	const [layout, groups] = await Promise.all([
		readContent(scope.state.content.layout()),
		readContent(scope.state.content.skillGroups()),
	]);
	return { ...(await pageBase(scope, '/skills', layout)), groups };
}

export const shouldRevalidate = ignorePageParameter;

export const meta: Route.MetaFunction = ({ loaderData }) => seoMeta(loaderData.seo);

export default function Skills({ loaderData }: Route.ComponentProps): ReactNode {
	return (
		<TerminalPage command={loaderData.command}>
			<SkillsOutput title={loaderData.title} groups={loaderData.groups} />
		</TerminalPage>
	);
}
