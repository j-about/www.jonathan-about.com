/**
 * `GET /robots.txt`: crawling rules and the sitemap's address.
 */

import { requestScope } from '../server/pages.server.ts';
import { buildRobots } from '../server/seo.server.ts';
import type { Route } from './+types/robots';

export function loader({ context }: Route.LoaderArgs): Response {
	const { services } = requestScope(context);
	return new Response(buildRobots(services.environment.siteUrl), {
		headers: {
			'Content-Type': 'text/plain; charset=utf-8',
			'Cache-Control': 'public, max-age=3600',
		},
	});
}
