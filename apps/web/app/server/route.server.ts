/**
 * Data of a location, loaded before anything is rendered so that the status
 * of the response is known when it starts.
 *
 * The layout loader and the loader of the matched page run in parallel. The
 * layout's failure decides the result first: without a layout the location
 * shows the 503 (content unavailable) or 500 page. Otherwise a `PageError` of
 * the page loader becomes the 404 or 503 result, and any other error the 500
 * result, reported through `onUnexpectedError`.
 */

import type { PageResult, RouteData } from '../lib/route-data.ts';
import { matchRoute } from '../routes.ts';
import { loadLayout, PAGE_LOADERS } from './loaders.server.ts';
import { PageError } from './pages.server.ts';
import type { RequestScope } from './scope.server.ts';

function errorResult(reason: unknown, onUnexpectedError: (error: unknown) => void): PageResult {
	if (reason instanceof PageError) {
		return reason.payload;
	}
	onUnexpectedError(reason);
	return { kind: 'error' };
}

export async function loadRoute(
	scope: RequestScope,
	pathname: string,
	onUnexpectedError: (error: unknown) => void,
): Promise<RouteData> {
	const match = matchRoute(pathname);
	const [layout, page] = await Promise.allSettled([
		loadLayout(scope),
		PAGE_LOADERS[match.id](scope, { pathname, params: match.params }),
	]);
	if (layout.status === 'rejected') {
		if (page.status === 'rejected' && !(page.reason instanceof PageError)) {
			onUnexpectedError(page.reason);
		}
		return { layout: null, page: errorResult(layout.reason, onUnexpectedError) };
	}
	if (page.status === 'rejected') {
		return { layout: layout.value, page: errorResult(page.reason, onUnexpectedError) };
	}
	return { layout: layout.value, page: { kind: 'page', data: page.value } };
}
