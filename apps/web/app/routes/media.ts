/**
 * `GET /media/<file id>/<version>`: share images, proxied from Directus
 * through the `share` preset (see `app/server/media.server.ts`).
 *
 * - referenced file, current version: the image, `Cache-Control: public,
 *   max-age=31536000, immutable`;
 * - referenced file, outdated version: `307` to the current URL, not cached;
 * - unknown or unreferenced file: `404`;
 * - Directus unreachable: `503` with `Retry-After`.
 */

import { RETRY_AFTER_SECONDS } from '../lib/errors.ts';
import { ContentUnavailableError } from '../server/errors.server.ts';
import { notFoundResponse, textResponse } from '../server/http.server.ts';
import { fetchMedia, referencedFiles, resolveMedia } from '../server/media.server.ts';
import { requestScope } from '../server/pages.server.ts';
import type { Route } from './+types/media';

/** Time allowed for Directus to answer with the image, in milliseconds. */
const MEDIA_TIMEOUT_MS = 10_000;

function unavailableResponse(): Response {
	return textResponse(503, 'Service Unavailable\n', { 'Retry-After': String(RETRY_AFTER_SECONDS) });
}

export async function loader({ params, context }: Route.LoaderArgs): Promise<Response> {
	const { services, state } = requestScope(context);
	let layout: Awaited<ReturnType<typeof state.content.layout>>;
	try {
		layout = await state.content.layout();
	} catch (error) {
		if (error instanceof ContentUnavailableError) {
			return unavailableResponse();
		}
		throw error;
	}
	const resolution = resolveMedia(params.id, params.version, referencedFiles(layout));
	switch (resolution.kind) {
		case 'not-found':
			return notFoundResponse();
		case 'redirect':
			return new Response(null, {
				status: 307,
				headers: { Location: resolution.location, 'Cache-Control': 'no-cache' },
			});
		case 'serve': {
			const result = await fetchMedia(services.directus, resolution.file, MEDIA_TIMEOUT_MS);
			switch (result.kind) {
				case 'ok':
					return result.response;
				case 'not-found':
					return notFoundResponse();
				case 'unavailable':
					services.logger.warn('Media unavailable', { module: 'media', file: resolution.file.id });
					return unavailableResponse();
			}
		}
	}
}
