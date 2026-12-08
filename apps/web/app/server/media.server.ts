/**
 * Media proxy: `/media/<file id>/<version>` serves a file of `directus_files`
 * through the `share` transformation preset, with the read token.
 *
 * Only files referenced by content the website serves are proxied
 * (`site_settings.default_share_image`, `pages.share_image`); any other ID is
 * unknown. The version segment is derived from the file's `modified_on`
 * timestamp (`uploaded_on` when it is missing), so the URL changes whenever
 * the file changes and responses can be cached as immutable. A request for
 * an outdated version is redirected to the current URL.
 */

import type { LayoutContent, MediaFile } from '../lib/content.ts';
import { mediaPath } from '../lib/routes.ts';
import type { DirectusGateway } from './directus.server.ts';

/** Transformation preset of the share images (`storage_asset_presets` in the Directus settings). */
export const SHARE_PRESET = 'share';

/** Dimensions the `share` preset produces. */
export const SHARE_IMAGE_SIZE = { width: 1200, height: 630 } as const;

/** Directus file IDs are UUIDs. */
const FILE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Image types the share preset may answer with. */
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';

export function isFileId(value: string): boolean {
	return FILE_ID.test(value);
}

/**
 * Version segment of a file: its `modified_on` timestamp (or `uploaded_on`)
 * as milliseconds since the epoch in base 36; `null` without a valid timestamp.
 */
export function mediaVersion(modifiedOn: string | null, uploadedOn: string | null): string | null {
	const timestamp = modifiedOn ?? uploadedOn;
	if (timestamp === null) {
		return null;
	}
	const milliseconds = Date.parse(timestamp);
	return Number.isFinite(milliseconds) && milliseconds >= 0 ? milliseconds.toString(36) : null;
}

/** Files referenced by the layout content, by ID. */
export function referencedFiles(layout: LayoutContent): ReadonlyMap<string, MediaFile> {
	const files = new Map<string, MediaFile>();
	const add = (file: MediaFile | null): void => {
		if (file !== null) {
			files.set(file.id, file);
		}
	};
	add(layout.site.defaultShareImage);
	for (const page of layout.pages) {
		add(page.shareImage);
	}
	return files;
}

export type MediaResolution =
	| { readonly kind: 'not-found' }
	| { readonly kind: 'redirect'; readonly location: string }
	| { readonly kind: 'serve'; readonly file: MediaFile };

/** Decides what `/media/<id>/<version>` answers, given the files content references. */
export function resolveMedia(
	id: string,
	version: string,
	files: ReadonlyMap<string, MediaFile>,
): MediaResolution {
	if (!isFileId(id)) {
		return { kind: 'not-found' };
	}
	const file = files.get(id);
	if (file === undefined) {
		return { kind: 'not-found' };
	}
	if (file.version !== version) {
		return { kind: 'redirect', location: mediaPath(file) };
	}
	return { kind: 'serve', file };
}

export type MediaFetchResult =
	| { readonly kind: 'ok'; readonly response: Response }
	| { readonly kind: 'not-found' }
	| { readonly kind: 'unavailable' };

/**
 * Fetches the file through the share preset and builds the response sent to
 * the browser: the image bytes with their type and length, cached as
 * immutable. Directus headers other than these are not forwarded.
 */
export async function fetchMedia(
	gateway: DirectusGateway,
	file: MediaFile,
	timeoutMs: number,
): Promise<MediaFetchResult> {
	let upstream: Response;
	try {
		upstream = await gateway.fetchAsset(file.id, SHARE_PRESET, timeoutMs);
	} catch {
		return { kind: 'unavailable' };
	}
	if (upstream.status === 404 || upstream.status === 403) {
		await upstream.body?.cancel();
		return { kind: 'not-found' };
	}
	const type = upstream.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
	if (!upstream.ok || upstream.body === null || !IMAGE_TYPES.has(type)) {
		await upstream.body?.cancel();
		return { kind: 'unavailable' };
	}
	const headers = new Headers({
		'Content-Type': type,
		'Cache-Control': IMMUTABLE_CACHE_CONTROL,
	});
	const length = upstream.headers.get('content-length');
	if (length !== null && /^[0-9]+$/.test(length)) {
		headers.set('Content-Length', length);
	}
	return { kind: 'ok', response: new Response(upstream.body, { status: 200, headers }) };
}
