/**
 * `GET /api/preview/<token>/<path>`: entry point of Directus Live Preview.
 *
 * With the right `PREVIEW_TOKEN` (compared in constant time), the response
 * sets the preview cookie and redirects to `/<path>`; with any other token it
 * is a plain 404, the same as for a path that does not exist. In preview mode
 * pages are read straight from Directus, bypassing the cache, and are not
 * indexed.
 */

import { NOINDEX_CONTENT } from '../lib/seo.ts';
import { notFoundResponse } from '../server/http.server.ts';
import { requestScope } from '../server/pages.server.ts';
import {
	createPreviewCookieValue,
	previewRedirectPath,
	previewSetCookie,
	secretsMatch,
} from '../server/tokens.server.ts';
import type { Route } from './+types/api.preview';

export function loader({ request, params, context }: Route.LoaderArgs): Response {
	const { services } = requestScope(context);
	const { environment } = services;
	if (!secretsMatch(params.token, environment.previewToken)) {
		return notFoundResponse();
	}
	const location = previewRedirectPath(params['*'] ?? '', new URL(request.url).search);
	const cookie = createPreviewCookieValue(environment.previewToken, services.now());
	services.logger.child({ module: 'preview' }).info('Preview mode started', {
		path: new URL(location, environment.siteUrl).pathname,
	});
	return new Response(null, {
		status: 302,
		headers: {
			Location: location,
			'Set-Cookie': previewSetCookie(cookie, environment.siteUrl.startsWith('https:')),
			'Cache-Control': 'no-store',
			'X-Robots-Tag': NOINDEX_CONTENT,
		},
	});
}
