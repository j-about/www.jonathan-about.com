/**
 * Every path no other route matches: the 404 "command not found" response,
 * rendered by the root error boundary.
 */

import { requestScope, throwNotFound } from '../server/pages.server.ts';
import type { Route } from './+types/not-found';

export async function loader({ context, request }: Route.LoaderArgs): Promise<never> {
	return throwNotFound(requestScope(context), new URL(request.url).pathname);
}

export default function NotFound(): null {
	return null;
}
