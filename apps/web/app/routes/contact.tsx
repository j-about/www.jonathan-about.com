/**
 * `/contact`: the contact links; `https:` links are external.
 */

import type { ReactNode } from 'react';
import { ContactOutput } from '../components/Outputs.tsx';
import { TerminalPage } from '../components/Terminal.tsx';
import { ignorePageParameter } from '../lib/revalidation.ts';
import { seoMeta } from '../lib/seo.ts';
import { pageBase, readContent, requestScope } from '../server/pages.server.ts';
import type { Route } from './+types/contact';

export async function loader({ context }: Route.LoaderArgs) {
	const scope = requestScope(context);
	const [layout, links] = await Promise.all([
		readContent(scope.state.content.layout()),
		readContent(scope.state.content.contactLinks()),
	]);
	return { ...(await pageBase(scope, '/contact', layout)), links };
}

export const shouldRevalidate = ignorePageParameter;

export const meta: Route.MetaFunction = ({ loaderData }) => seoMeta(loaderData.seo);

export default function Contact({ loaderData }: Route.ComponentProps): ReactNode {
	return (
		<TerminalPage command={loaderData.command}>
			<ContactOutput title={loaderData.title} links={loaderData.links} />
		</TerminalPage>
	);
}
