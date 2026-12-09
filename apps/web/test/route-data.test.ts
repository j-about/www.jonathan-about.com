import { describe, expect, it } from 'vitest';
import {
	type DocumentPayload,
	dataKey,
	dataUrl,
	isRouteData,
	parseDocumentPayload,
	type RouteData,
	serialiseDocumentPayload,
	statusOf,
} from '../app/lib/route-data.ts';

const DOCUMENT = { showGate: false, preview: false, visualEditorOrigin: null, introModules: [] };

function payloadWith(command: string): DocumentPayload {
	return {
		document: DOCUMENT,
		data: { layout: null, page: { kind: 'not-found', command, suggestions: [] } },
	};
}

describe('serialiseDocumentPayload', () => {
	it('cannot close the script element or start a comment', () => {
		const text = serialiseDocumentPayload(payloadWith('</script><script>alert(1)</script><!--'));
		expect(text).not.toContain('<');
		expect(text).not.toContain('>');
		expect(text).toContain('\\u003c/script\\u003e');
		expect(text).toContain('\\u003c!--');
	});

	it('escapes ampersands and the line separators', () => {
		const text = serialiseDocumentPayload(payloadWith('a&b\u2028c\u2029d'));
		expect(text).not.toMatch(/[&\u2028\u2029]/);
		expect(text).toContain('a\\u0026b\\u2028c\\u2029d');
	});

	it('reads back to the same payload', () => {
		const payload = payloadWith('</script>&\u2028\u2029"\'\\');
		expect(parseDocumentPayload(serialiseDocumentPayload(payload))).toEqual(payload);
	});
});

describe('parseDocumentPayload', () => {
	it('refuses text that is not a payload', () => {
		expect(parseDocumentPayload('not json')).toBeNull();
		expect(parseDocumentPayload('[]')).toBeNull();
		expect(parseDocumentPayload('{"document":{},"data":{}}')).toBeNull();
		expect(
			parseDocumentPayload(
				JSON.stringify({ document: DOCUMENT, data: { layout: null, page: { kind: 'other' } } }),
			),
		).toBeNull();
		expect(
			parseDocumentPayload(
				JSON.stringify({
					document: { ...DOCUMENT, showGate: 'yes' },
					data: { layout: null, page: { kind: 'error' } },
				}),
			),
		).toBeNull();
		for (const introModules of [undefined, '/assets/intro.js', [1]]) {
			expect(
				parseDocumentPayload(
					JSON.stringify({
						document: { ...DOCUMENT, introModules },
						data: { layout: null, page: { kind: 'error' } },
					}),
				),
			).toBeNull();
		}
	});
});

describe('isRouteData', () => {
	it('accepts a layout or null with a page result', () => {
		const data: RouteData = { layout: null, page: { kind: 'unavailable' } };
		expect(isRouteData(data)).toBe(true);
		expect(isRouteData({ layout: [], page: { kind: 'error' } })).toBe(false);
		expect(isRouteData({ layout: null })).toBe(false);
	});
});

describe('statusOf', () => {
	it('gives the status of each result', () => {
		expect(statusOf({ kind: 'not-found', command: 'nope', suggestions: [] })).toBe(404);
		expect(statusOf({ kind: 'unavailable' })).toBe(503);
		expect(statusOf({ kind: 'error' })).toBe(500);
	});
});

describe('dataKey and dataUrl', () => {
	const key = (path: string) => dataKey(new URL(path, 'http://localhost'));

	it('ignores the screen and the order of the search parameters', () => {
		expect(key('/skills?page=3')).toBe('/skills');
		expect(key('/?b=2&page=2&a=1')).toBe('/?a=1&b=2');
		expect(key('/skills#top')).toBe('/skills');
	});

	it('addresses the data endpoint', () => {
		expect(dataUrl(key('/'))).toBe('/_data/');
		expect(dataUrl(key('/projects/alpha?fps'))).toBe('/_data/projects/alpha?fps=');
	});
});
