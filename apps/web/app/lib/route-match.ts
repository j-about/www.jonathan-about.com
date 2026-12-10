/**
 * Route matching of the website: the pages (`app/routes.ts`) and the
 * endpoints of the server (`app/server/site.server.ts`) match the path of a
 * URL through `matchFirstRoute` only.
 *
 * Paths are matched with React Router's `matchRoutes`: case-insensitive, a
 * trailing slash allowed, each segment percent-decoded before matching, so
 * parameters are decoded. Whether the path decodes is decided first: a path
 * with a segment that does not percent-decode (`/%`, `/skills%zz`,
 * `/%E0%A4%A`) matches no route and never reaches `matchRoutes`, which would
 * otherwise write the raw path to the console before matching it undecoded.
 * `matchRouteShape` tells which route such a path addresses, so that the
 * server can answer it as that route answers a parameter that names nothing.
 */

import { matchRoutes, type RouteObject } from 'react-router';

function decodesSegment(segment: string): boolean {
	try {
		decodeURIComponent(segment);
		return true;
	} catch {
		return false;
	}
}

/** Whether every segment of `pathname` percent-decodes (UTF-8), as `matchRoutes` decodes it. */
export function decodesPath(pathname: string): boolean {
	return pathname.split('/').every(decodesSegment);
}

/**
 * Stands for a segment that does not percent-decode in `matchRouteShape`:
 * it decodes to `%`, which no static segment of the website's routes holds,
 * so it can only fill a parameter.
 */
const UNDECODABLE_SEGMENT = '%25';

export interface PathMatch<Route> {
	readonly route: Route;
	/** Decoded path parameters; `*` is the rest of a path ending in `/*`. */
	readonly params: Readonly<Record<string, string | undefined>>;
}

/**
 * The first route of `routes` that matches `pathname`, with its decoded
 * parameters; `null` when none does, or when the path does not decode.
 */
export function matchFirstRoute<Route extends RouteObject>(
	routes: Route[],
	pathname: string,
): PathMatch<Route> | null {
	if (!decodesPath(pathname)) {
		return null;
	}
	const match = matchRoutes(routes, pathname)?.[0];
	return match === undefined ? null : { route: match.route, params: match.params };
}

/**
 * The first route of `routes` whose path `pathname` has when each segment
 * that does not percent-decode is read as a parameter value: the route a
 * path addresses although it matches none because of its encoding
 * (`/media/%/1` addresses `/media/:id/:version`). `null` when none does.
 */
export function matchRouteShape<Route extends RouteObject>(
	routes: Route[],
	pathname: string,
): Route | null {
	const shape = pathname
		.split('/')
		.map((segment) => (decodesSegment(segment) ? segment : UNDECODABLE_SEGMENT))
		.join('/');
	return matchFirstRoute(routes, shape)?.route ?? null;
}
