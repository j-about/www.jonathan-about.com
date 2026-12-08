import { describe, expect, it } from 'vitest';
import type { DirectusGateway } from '../app/server/directus.server.ts';
import { DirectusRequestError } from '../app/server/errors.server.ts';
import {
	fetchMedia,
	IMMUTABLE_CACHE_CONTROL,
	mediaVersion,
	referencedFiles,
	resolveMedia,
	SHARE_PRESET,
} from '../app/server/media.server.ts';
import { LAYOUT, PROJECTS_IMAGE, SHARE_IMAGE } from './fixtures.ts';

describe('mediaVersion', () => {
	it('derives the version from modified_on, then uploaded_on', () => {
		const modified = '2025-03-01T10:00:00.000Z';
		const uploaded = '2024-01-01T00:00:00.000Z';
		expect(mediaVersion(modified, uploaded)).toBe(Date.parse(modified).toString(36));
		expect(mediaVersion(null, uploaded)).toBe(Date.parse(uploaded).toString(36));
		expect(mediaVersion(modified, uploaded)).not.toBe(mediaVersion(null, uploaded));
	});

	it('has no version without a valid timestamp', () => {
		expect(mediaVersion(null, null)).toBeNull();
		expect(mediaVersion('not a date', null)).toBeNull();
	});
});

describe('resolveMedia', () => {
	const files = referencedFiles(LAYOUT);

	it('knows the files referenced by the settings and the pages', () => {
		expect([...files.keys()].sort()).toEqual([PROJECTS_IMAGE.id, SHARE_IMAGE.id].sort());
	});

	it('serves the current version of a referenced file', () => {
		expect(resolveMedia(SHARE_IMAGE.id, SHARE_IMAGE.version, files)).toEqual({
			kind: 'serve',
			file: SHARE_IMAGE,
		});
	});

	it('redirects an outdated version to the current URL', () => {
		expect(resolveMedia(SHARE_IMAGE.id, 'old', files)).toEqual({
			kind: 'redirect',
			location: `/media/${SHARE_IMAGE.id}/${SHARE_IMAGE.version}`,
		});
	});

	it('does not know files that content does not reference', () => {
		expect(resolveMedia('11111111-2222-4333-8444-555555555555', 'x', files)).toEqual({
			kind: 'not-found',
		});
		expect(resolveMedia('../../server/info', 'x', files)).toEqual({ kind: 'not-found' });
	});
});

function gateway(respond: () => Promise<Response>): DirectusGateway & { calls: string[] } {
	const calls: string[] = [];
	return {
		calls,
		request: () => Promise.reject(new Error('not used')),
		ping: () => Promise.resolve(true),
		fetchAsset: (id, preset) => {
			calls.push(`${id}?key=${preset}`);
			return respond();
		},
	};
}

describe('fetchMedia', () => {
	it('streams the image through the share preset, cached as immutable', async () => {
		const directus = gateway(() =>
			Promise.resolve(
				new Response('jpeg bytes', {
					headers: {
						'Content-Type': 'image/jpeg',
						'Content-Length': '10',
						'Set-Cookie': 'directus=1',
						'X-Powered-By': 'Directus',
					},
				}),
			),
		);
		const result = await fetchMedia(directus, SHARE_IMAGE, 1000);
		expect(directus.calls).toEqual([`${SHARE_IMAGE.id}?key=${SHARE_PRESET}`]);
		if (result.kind !== 'ok') {
			throw new Error(`unexpected result ${result.kind}`);
		}
		expect(result.response.headers.get('Cache-Control')).toBe(IMMUTABLE_CACHE_CONTROL);
		expect(result.response.headers.get('Content-Type')).toBe('image/jpeg');
		expect(result.response.headers.get('Content-Length')).toBe('10');
		expect(result.response.headers.get('Set-Cookie')).toBeNull();
		expect(result.response.headers.get('X-Powered-By')).toBeNull();
		expect(await result.response.text()).toBe('jpeg bytes');
	});

	it('reports a missing file as not found', async () => {
		const result = await fetchMedia(
			gateway(() => Promise.resolve(new Response('', { status: 403 }))),
			SHARE_IMAGE,
			1000,
		);
		expect(result.kind).toBe('not-found');
	});

	it('reports Directus errors, timeouts and unexpected types as unavailable', async () => {
		const failures = [
			() => Promise.resolve(new Response('', { status: 500 })),
			() => Promise.reject(new DirectusRequestError('Directus request timed out', null)),
			() =>
				Promise.resolve(new Response('<svg/>', { headers: { 'Content-Type': 'image/svg+xml' } })),
		];
		for (const failure of failures) {
			expect((await fetchMedia(gateway(failure), SHARE_IMAGE, 1000)).kind).toBe('unavailable');
		}
	});
});
