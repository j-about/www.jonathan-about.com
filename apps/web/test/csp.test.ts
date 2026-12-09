import { describe, expect, it } from 'vitest';
import {
	buildDocumentPolicy,
	type ContentSecurityPolicyOptions,
	NON_DOCUMENT_POLICY,
	parseExtraOrigins,
} from '../app/server/csp.server.ts';

const OPTIONS: ContentSecurityPolicyOptions = {
	nonce: 'bm9uY2Utbm9uY2Utbm9uY2U=',
	frameAncestor: 'https://cms.example.com',
	extraOrigins: [],
	upgradeInsecureRequests: true,
	development: false,
	visualEditing: false,
};

function directives(policy: string): Map<string, string[]> {
	return new Map(
		policy.split('; ').map((directive) => {
			const [name = '', ...sources] = directive.split(' ');
			return [name, sources];
		}),
	);
}

describe('buildDocumentPolicy', () => {
	it('allows scripts by nonce with strict-dynamic only', () => {
		const policy = directives(buildDocumentPolicy(OPTIONS));
		expect(policy.get('script-src')).toEqual([
			"'nonce-bm9uY2Utbm9uY2Utbm9uY2U='",
			"'strict-dynamic'",
			'https:',
			"'unsafe-inline'",
		]);
		expect(policy.get('object-src')).toEqual(["'none'"]);
		expect(policy.get('base-uri')).toEqual(["'none'"]);
		expect(policy.get('default-src')).toEqual(["'self'"]);
		expect(policy.has('upgrade-insecure-requests')).toBe(true);
	});

	it('lets only the Directus Studio frame the website', () => {
		const policy = directives(buildDocumentPolicy(OPTIONS));
		expect(policy.get('frame-ancestors')).toEqual(['https://cms.example.com']);
	});

	it('allows Cookiebot and Google Tag Manager', () => {
		const policy = directives(buildDocumentPolicy(OPTIONS));
		expect(policy.get('connect-src')).toEqual(
			expect.arrayContaining([
				'https://consent.cookiebot.com',
				'https://consentcdn.cookiebot.com',
				'https://*.google-analytics.com',
				'https://www.googletagmanager.com',
			]),
		);
		expect(policy.get('frame-src')).toEqual(
			expect.arrayContaining(['https://consentcdn.cookiebot.com']),
		);
	});

	it('adds the extra origins to connect-src, img-src and frame-src', () => {
		const policy = directives(
			buildDocumentPolicy({ ...OPTIONS, extraOrigins: ['https://extra.example.com'] }),
		);
		for (const name of ['connect-src', 'img-src', 'frame-src']) {
			expect(policy.get(name)).toContain('https://extra.example.com');
		}
		expect(policy.get('script-src')).not.toContain('https://extra.example.com');
	});

	it('allows eval in development only, and omits upgrade-insecure-requests over HTTP', () => {
		const policy = directives(
			buildDocumentPolicy({ ...OPTIONS, development: true, upgradeInsecureRequests: false }),
		);
		expect(policy.get('script-src')).toContain("'unsafe-eval'");
		expect(policy.has('upgrade-insecure-requests')).toBe(false);
	});

	it('allows data: images in preview mode only, for the Visual Editor', () => {
		expect(directives(buildDocumentPolicy(OPTIONS)).get('img-src')).not.toContain('data:');
		const preview = directives(buildDocumentPolicy({ ...OPTIONS, visualEditing: true }));
		expect(preview.get('img-src')).toContain('data:');
		expect(preview.get('script-src')).not.toContain('data:');
	});

	it('forbids everything in responses that are not documents', () => {
		expect(directives(NON_DOCUMENT_POLICY).get('default-src')).toEqual(["'none'"]);
		expect(directives(NON_DOCUMENT_POLICY).get('frame-ancestors')).toEqual(["'none'"]);
	});
});

describe('parseExtraOrigins', () => {
	it('keeps HTTPS origins and counts rejected lines', () => {
		expect(
			parseExtraOrigins(
				[
					'https://a.example.com',
					'https://a.example.com/',
					'  https://b.example.com:8443  ',
					'',
					'http://insecure.example.com',
					'https://*.wildcard.example.com',
					'https://c.example.com/path',
					"https://d.example.com 'unsafe-eval'",
					'https://localhost',
				].join('\n'),
			),
		).toEqual({
			origins: ['https://a.example.com', 'https://b.example.com:8443'],
			rejected: 5,
		});
	});

	it('accepts an empty field', () => {
		expect(parseExtraOrigins(null)).toEqual({ origins: [], rejected: 0 });
	});
});
