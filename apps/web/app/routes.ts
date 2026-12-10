/**
 * Route table of the pages, shared by the server, which loads the data of
 * the matched page, and the client and the server renderer, which render
 * the page of the same match (`PageRoutes`, `app/pages.tsx`).
 *
 * Paths are matched with `matchFirstRoute` (`app/lib/route-match.ts`):
 * case-insensitive, a trailing slash allowed, parameters decoded. The final
 * splat route matches every other path, and a path that does not
 * percent-decode matches it too; its page is the 404 "command not found"
 * output. The HTTP endpoints (webhook, preview, media, sitemap, robots.txt,
 * data) are routes of the server, see `app/server/site.server.ts`.
 */

import { matchFirstRoute } from './lib/route-match.ts';

export const ROUTES = [
	{ id: 'home', path: '/' },
	{ id: 'skills', path: '/skills' },
	{ id: 'projects', path: '/projects' },
	{ id: 'project', path: '/projects/:slug' },
	{ id: 'education', path: '/education' },
	{ id: 'contact', path: '/contact' },
	{ id: 'legal', path: '/legal' },
	{ id: 'not-found', path: '*' },
] as const;

export type RouteId = (typeof ROUTES)[number]['id'];

interface MatchableRoute {
	readonly id: RouteId;
	readonly path: string;
}

const MATCHABLE_ROUTES: MatchableRoute[] = ROUTES.map(({ id, path }) => ({ id, path }));

export interface RouteMatch {
	readonly id: RouteId;
	/** Decoded path parameters (`slug` of `/projects/:slug`). */
	readonly params: Readonly<Record<string, string | undefined>>;
}

/** The route of `pathname`; the splat route when no page matches or the path does not decode. */
export function matchRoute(pathname: string): RouteMatch {
	const match = matchFirstRoute(MATCHABLE_ROUTES, pathname);
	if (match === null) {
		return { id: 'not-found', params: {} };
	}
	return { id: match.route.id, params: match.params };
}
