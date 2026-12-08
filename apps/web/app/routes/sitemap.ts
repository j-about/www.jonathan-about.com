/**
 * `GET /sitemap.xml`: the canonical URL of every page and every project.
 */

import { readContent, requestScope } from '../server/pages.server.ts';
import { buildSitemap, sitemapPaths } from '../server/seo.server.ts';
import type { Route } from './+types/sitemap';

export async function loader({ context }: Route.LoaderArgs): Promise<Response> {
	const { services, state } = requestScope(context);
	const [layout, projects] = await Promise.all([
		readContent(state.content.layout()),
		readContent(state.content.projects()),
	]);
	return new Response(buildSitemap(services.environment.siteUrl, sitemapPaths(layout, projects)), {
		headers: {
			'Content-Type': 'application/xml; charset=utf-8',
			'Cache-Control': 'public, max-age=300',
		},
	});
}
