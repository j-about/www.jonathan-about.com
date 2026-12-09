/**
 * Route table of the pages, shared by the server, which loads the data of
 * the matched page, and the client, which renders it with `<Routes>`.
 *
 * Paths are matched with React Router's `matchRoutes`: case-insensitive, a
 * trailing slash allowed, parameters decoded. The final splat route matches
 * every other path; its page is the 404 "command not found" output. The HTTP
 * endpoints (webhook, preview, media, sitemap, robots.txt, data) are Express
 * routes of the server, see `app/server/site.server.ts`.
 */

import { matchRoutes } from 'react-router';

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

/** The route of `pathname`; the splat route when no page matches. */
export function matchRoute(pathname: string): RouteMatch {
	const match = matchRoutes(MATCHABLE_ROUTES, pathname)?.[0];
	if (match === undefined) {
		return { id: 'not-found', params: {} };
	}
	return { id: match.route.id, params: match.params };
}
