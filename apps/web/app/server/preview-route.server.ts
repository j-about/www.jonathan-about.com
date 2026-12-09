/**
 * The path of the preview entry point, `/api/preview/<token>/<path>`.
 *
 * The site router answers it (`app/server/site.server.ts`) and the logs hide
 * its token (`loggablePath`, `app/server/log.server.ts`). Both match it with
 * React Router's `matchRoutes` on the path of the request URL, where dot
 * segments are resolved: case-insensitive and with each segment
 * percent-decoded. So every form of the path the router accepts is a form
 * the logs recognise.
 */

import { matchRoutes } from 'react-router';

/** Route path of the preview entry point. */
export const PREVIEW_ROUTE_PATH = '/api/preview/:token/*';

const PREVIEW_ROUTES = [{ path: PREVIEW_ROUTE_PATH }];

/** Token and target path of a preview entry point path; `null` for any other path. */
export function matchPreviewPath(
	pathname: string,
): { readonly token: string; readonly rest: string } | null {
	const params = matchRoutes(PREVIEW_ROUTES, pathname)?.[0]?.params;
	if (params === undefined) {
		return null;
	}
	return { token: params.token ?? '', rest: params['*'] ?? '' };
}
