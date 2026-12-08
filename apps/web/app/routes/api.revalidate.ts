/**
 * `POST /api/revalidate`: cache invalidation webhook, called by the Directus
 * flow "Invalidate website cache" on every content change.
 *
 * The request must carry `Authorization: Bearer <REVALIDATE_TOKEN>`; the
 * token is compared in constant time. The optional JSON body
 * (`{"event": "items.update", "collection": "projects"}`) is only logged.
 * Every cached resource is marked invalid: the next request for it waits
 * for a fresh load from Directus.
 */

import { methodNotAllowedResponse, textResponse } from '../server/http.server.ts';
import { requestScope } from '../server/pages.server.ts';
import { bearerToken, secretsMatch } from '../server/tokens.server.ts';
import type { Route } from './+types/api.revalidate';

/** Largest request body accepted, in bytes. */
const MAX_BODY_BYTES = 4096;

/** Event and collection names, as Directus writes them. */
const NAME = /^[a-z0-9_.-]{1,64}$/;

interface RevalidationNotice {
	readonly event: string | null;
	readonly collection: string | null;
}

/** Parses the optional JSON body; `null` when it is not a JSON object. */
export function parseRevalidationNotice(body: string): RevalidationNotice | null {
	if (body.trim() === '') {
		return { event: null, collection: null };
	}
	let value: unknown;
	try {
		value = JSON.parse(body);
	} catch {
		return null;
	}
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		return null;
	}
	const name = (key: string): string | null => {
		const field: unknown = Object.hasOwn(value, key) ? Reflect.get(value, key) : undefined;
		return typeof field === 'string' && NAME.test(field) ? field : null;
	};
	return { event: name('event'), collection: name('collection') };
}

export function loader(): Response {
	return methodNotAllowedResponse('POST');
}

export async function action({ request, context }: Route.ActionArgs): Promise<Response> {
	const { services } = requestScope(context);
	const logger = services.logger.child({ module: 'revalidate' });
	if (request.method !== 'POST') {
		return methodNotAllowedResponse('POST');
	}
	const token = bearerToken(request.headers.get('Authorization'));
	if (token === null || !secretsMatch(token, services.environment.revalidateToken)) {
		logger.warn('Revalidation refused', {
			reason: token === null ? 'missing token' : 'invalid token',
		});
		return textResponse(401, 'Unauthorized\n', { 'WWW-Authenticate': 'Bearer' });
	}
	const length = Number(request.headers.get('Content-Length') ?? '0');
	if (!Number.isFinite(length) || length > MAX_BODY_BYTES) {
		return textResponse(413, 'Payload Too Large\n');
	}
	const body = await request.text();
	if (Buffer.byteLength(body, 'utf8') > MAX_BODY_BYTES) {
		return textResponse(413, 'Payload Too Large\n');
	}
	const notice = parseRevalidationNotice(body);
	if (notice === null) {
		return textResponse(400, 'Bad Request\n');
	}
	services.content.invalidate();
	logger.info('Content cache invalidated', { event: notice.event, collection: notice.collection });
	return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
}
