/**
 * `/education`: education entries, most recent first, with their dates.
 */

import type { ReactNode } from 'react';
import { EducationOutput } from '../components/Outputs.tsx';
import { TerminalPage } from '../components/Terminal.tsx';
import { ignorePageParameter } from '../lib/revalidation.ts';
import { seoMeta } from '../lib/seo.ts';
import { pageBase, readContent, requestScope } from '../server/pages.server.ts';
import type { Route } from './+types/education';

export async function loader({ context }: Route.LoaderArgs) {
	const scope = requestScope(context);
	const [layout, entries] = await Promise.all([
		readContent(scope.state.content.layout()),
		readContent(scope.state.content.education()),
	]);
	return { ...(await pageBase(scope, '/education', layout)), entries };
}

export const shouldRevalidate = ignorePageParameter;

export const meta: Route.MetaFunction = ({ loaderData }) => seoMeta(loaderData.seo);

export default function Education({ loaderData }: Route.ComponentProps): ReactNode {
	return (
		<TerminalPage command={loaderData.command}>
			<EducationOutput title={loaderData.title} entries={loaderData.entries} />
		</TerminalPage>
	);
}
