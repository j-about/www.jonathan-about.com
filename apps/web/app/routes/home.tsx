/**
 * `/`: the `whoami` output (name, job title, expertise) and the menu. The
 * page carries the JSON-LD `Person` and `WebSite` of the site.
 */

import type { ReactNode } from 'react';
import { HomeOutput } from '../components/Outputs.tsx';
import { TerminalPage } from '../components/Terminal.tsx';
import { ignorePageParameter } from '../lib/revalidation.ts';
import { seoMeta, structuredData } from '../lib/seo.ts';
import { pageBase, readContent, requestScope } from '../server/pages.server.ts';
import type { Route } from './+types/home';

export async function loader({ context }: Route.LoaderArgs) {
	const scope = requestScope(context);
	const [layout, contactLinks] = await Promise.all([
		readContent(scope.state.content.layout()),
		readContent(scope.state.content.contactLinks()),
	]);
	const base = await pageBase(scope, '/', layout);
	return {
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

export const shouldRevalidate = ignorePageParameter;

export const meta: Route.MetaFunction = ({ loaderData }) => [
	...seoMeta(loaderData.seo),
	{ 'script:ld+json': loaderData.structuredData },
];

export default function Home({ loaderData }: Route.ComponentProps): ReactNode {
	return (
		<TerminalPage command={loaderData.command}>
			<HomeOutput profile={loaderData.profile} />
		</TerminalPage>
	);
}
