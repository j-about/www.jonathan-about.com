import { afterEach, describe, expect, it, vi } from 'vitest';
import { decodesPath, matchFirstRoute, matchRouteShape } from '../app/lib/route-match.ts';
import { matchRoute } from '../app/routes.ts';
import { matchResource } from '../app/server/site.server.ts';

/** Paths with a segment that does not percent-decode as UTF-8. */
const UNDECODABLE = [
	'/%',
	'/skills%zz',
	'/%E0%A4%A',
	'/media/%/x',
	'/projects/%C0%AF',
	'/api/preview/x/%',
	`/api/preview/${'b'.repeat(64)}%`,
];

afterEach(() => {
	vi.restoreAllMocks();
});

describe('decodesPath', () => {
	it('accepts a path whose every segment percent-decodes', () => {
		for (const path of ['/', '', '/skills', '/a%20b', '/%E2%9C%93', '/a%2Fb', '/a%25zz', '//x']) {
			expect(decodesPath(path), path).toBe(true);
		}
	});

	it('refuses a path with a malformed or invalid UTF-8 percent-encoding', () => {
		for (const path of UNDECODABLE) {
			expect(decodesPath(path), path).toBe(false);
		}
	});
});

describe('matchFirstRoute', () => {
	const routes = [{ path: '/a/:id' }, { path: '*' }];

	it('matches decoded parameters, without a letter case or with a trailing slash', () => {
		expect(matchFirstRoute(routes, '/A/x%20y/')).toEqual({
			route: routes[0],
			params: { id: 'x y' },
		});
	});

	it('matches no route, not even a splat, and writes nothing when the path does not decode', () => {
		const warn = vi.spyOn(console, 'warn');
		const error = vi.spyOn(console, 'error');
		for (const path of UNDECODABLE) {
			expect(matchFirstRoute(routes, path), path).toBeNull();
		}
		expect(warn).not.toHaveBeenCalled();
		expect(error).not.toHaveBeenCalled();
	});
});

describe('matchRouteShape', () => {
	const routes = [{ path: '/api/revalidate' }, { path: '/a/:id/*' }, { path: '/b/:id/:version' }];

	it('reads each segment that does not decode as a parameter value', () => {
		expect(matchRouteShape(routes, '/a/%')).toBe(routes[1]);
		expect(matchRouteShape(routes, '/A/x/y/%E0%A4%A/z')).toBe(routes[1]);
		expect(matchRouteShape(routes, '/b/%zz/1')).toBe(routes[2]);
		expect(matchRouteShape(routes, '/b/1/%')).toBe(routes[2]);
	});

	it('never fills a static segment with one that does not decode', () => {
		const warn = vi.spyOn(console, 'warn');
		for (const path of ['/api/revalidate%', '/api/%', '/%/x/y', '/b%/1/2', '/b/%', '/%']) {
			expect(matchRouteShape(routes, path), path).toBeNull();
		}
		expect(warn).not.toHaveBeenCalled();
	});
});

describe('route matching of the pages and the endpoints', () => {
	it('gives a path that does not decode the not-found page and no endpoint unless it has its shape', () => {
		const warn = vi.spyOn(console, 'warn');
		for (const path of UNDECODABLE) {
			expect(matchRoute(path), path).toEqual({ id: 'not-found', params: {} });
		}
		for (const path of ['/%', '/skills%zz', '/%E0%A4%A', '/projects/%C0%AF', '/api/revalidate%']) {
			expect(matchResource(path, 'GET'), path).toBeNull();
		}
		expect(warn).not.toHaveBeenCalled();
	});

	it('gives a path with the shape of an endpoint with parameters that endpoint, without parameters', () => {
		const warn = vi.spyOn(console, 'warn');
		for (const path of ['/media/%/x', '/api/preview/x/%', `/api/preview/${'b'.repeat(64)}%`]) {
			expect(matchResource(path, 'GET')?.params, path).toEqual({});
			expect(matchResource(path, 'HEAD')?.params, path).toEqual({});
			expect(matchResource(path, 'POST'), path).toBeNull();
		}
		expect(warn).not.toHaveBeenCalled();
	});

	it('still matches the pages and the endpoints of decodable paths', () => {
		expect(matchRoute('/Projects/alpha%2Dx')).toEqual({
			id: 'project',
			params: { slug: 'alpha-x' },
		});
		expect(matchRoute('/skills/')).toEqual({ id: 'skills', params: {} });
		expect(matchResource('/media/a%2Db/c', 'GET')?.params).toMatchObject({
			id: 'a-b',
			version: 'c',
		});
	});
});
