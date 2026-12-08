/**
 * `/legal`: the legal sections, each with its own anchor (`/legal#<slug>`).
 */

import type { ReactNode } from 'react';
import { LegalOutput } from '../components/Outputs.tsx';
import { TerminalPage } from '../components/Terminal.tsx';
import { useTerminalChrome } from '../lib/root-data.ts';
import { seoMeta } from '../lib/seo.ts';
import { pageBase, readContent, requestScope } from '../server/pages.server.ts';
import type { Route } from './+types/legal';

export async function loader({ context }: Route.LoaderArgs) {
	const scope = requestScope(context);
	const [layout, sections] = await Promise.all([
		readContent(scope.state.content.layout()),
		readContent(scope.state.content.legalSections()),
	]);
	return { ...(await pageBase(scope, '/legal', layout)), sections };
}

export const meta: Route.MetaFunction = ({ loaderData }) => seoMeta(loaderData.seo);

export default function Legal({ loaderData }: Route.ComponentProps): ReactNode {
	return (
		<TerminalPage chrome={useTerminalChrome()} command={loaderData.command}>
			<LegalOutput title={loaderData.title} sections={loaderData.sections} />
		</TerminalPage>
	);
}
