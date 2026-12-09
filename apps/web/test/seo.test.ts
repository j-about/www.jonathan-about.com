import { describe, expect, it } from 'vitest';
import { absoluteUrl, seoMeta, serialiseJsonForScript, structuredData } from '../app/lib/seo.ts';
import {
	buildRobots,
	buildSitemap,
	pageSeo,
	projectSeo,
	sitemapPaths,
} from '../app/server/seo.server.ts';
import { LAYOUT, PROJECTS, PROJECTS_IMAGE, SHARE_IMAGE } from './fixtures.ts';

const SITE_URL = 'https://www.example.com';
const CONTEXT = { siteUrl: SITE_URL, layout: LAYOUT, preview: false };

describe('pageSeo', () => {
	it('uses the page fields and the canonical URL on SITE_URL', () => {
		expect(pageSeo(CONTEXT, '/')).toEqual({
			title: 'Jane Doe',
			description: 'Engineer.',
			canonicalUrl: 'https://www.example.com/',
			image: {
				url: `https://www.example.com/media/${SHARE_IMAGE.id}/${SHARE_IMAGE.version}`,
				width: 1200,
				height: 630,
				type: 'image/jpeg',
				alt: 'Jane Doe',
			},
			siteName: 'Jane Doe',
			xCreator: '@janedoe',
			noindex: false,
		});
	});

	it('falls back to the site defaults and uses the page share image', () => {
		const seo = pageSeo(CONTEXT, '/projects');
		expect(seo.title).toBe('Jane Doe | Engineer');
		expect(seo.description).toBe('Portfolio of Jane Doe.');
		expect(seo.canonicalUrl).toBe('https://www.example.com/projects');
		expect(seo.image?.url).toBe(
			`https://www.example.com/media/${PROJECTS_IMAGE.id}/${PROJECTS_IMAGE.version}`,
		);
	});

	it('marks preview pages as not indexable', () => {
		expect(pageSeo({ ...CONTEXT, preview: true }, '/').noindex).toBe(true);
	});
});

describe('projectSeo', () => {
	it('uses the project title and the share image of /projects', () => {
		const [alpha, beta] = PROJECTS;
		if (alpha === undefined || beta === undefined) {
			throw new Error('fixtures changed');
		}
		expect(projectSeo(CONTEXT, alpha)).toMatchObject({
			title: 'Alpha',
			description: 'Alpha project.',
			canonicalUrl: 'https://www.example.com/projects/alpha',
		});
		expect(projectSeo(CONTEXT, alpha).image?.url).toContain(PROJECTS_IMAGE.id);
		expect(projectSeo(CONTEXT, beta)).toMatchObject({
			title: 'Beta | Jane Doe',
			description: 'Portfolio of Jane Doe.',
		});
	});
});

describe('seoMeta', () => {
	it('describes the page for search engines, Open Graph and X', () => {
		const meta = seoMeta(pageSeo(CONTEXT, '/'));
		expect(meta).toContainEqual({ title: 'Jane Doe' });
		expect(meta).toContainEqual({ name: 'description', content: 'Engineer.' });
		expect(meta).toContainEqual({
			tagName: 'link',
			rel: 'canonical',
			href: 'https://www.example.com/',
		});
		expect(meta).toContainEqual({ property: 'og:url', content: 'https://www.example.com/' });
		expect(meta).toContainEqual({ name: 'twitter:card', content: 'summary_large_image' });
		expect(meta).toContainEqual({ name: 'twitter:creator', content: '@janedoe' });
		expect(meta).not.toContainEqual(expect.objectContaining({ name: 'robots' }));
	});

	it('adds noindex in preview mode', () => {
		const meta = seoMeta(pageSeo({ ...CONTEXT, preview: true }, '/'));
		expect(meta).toContainEqual({ name: 'robots', content: 'noindex, nofollow' });
	});
});

describe('structuredData', () => {
	it('describes the Person and the WebSite', () => {
		const graph = structuredData({
			siteUrl: SITE_URL,
			siteName: 'Jane Doe',
			description: 'Portfolio.',
			person: {
				name: 'Jane Doe',
				jobTitle: 'Engineer',
				knowsAbout: ['Data'],
				email: 'jane@example.com',
				telephone: '+33123456789',
				sameAs: ['https://github.com/jane'],
			},
		});
		expect(graph).toMatchObject({
			'@context': 'https://schema.org',
			'@graph': [
				{ '@type': 'Person', '@id': 'https://www.example.com/#person', name: 'Jane Doe' },
				{
					'@type': 'WebSite',
					url: 'https://www.example.com/',
					publisher: { '@id': 'https://www.example.com/#person' },
				},
			],
		});
	});

	it('serialises JSON that cannot close its script element', () => {
		const json = serialiseJsonForScript({ name: '</script><script>alert(1)</script>& ' });
		expect(json).not.toContain('<');
		expect(json).not.toContain('>');
		expect(json).not.toContain(' ');
		expect(JSON.parse(json)).toEqual({ name: '</script><script>alert(1)</script>& ' });
	});
});

describe('sitemap and robots', () => {
	it('lists every page in menu order, then every project', () => {
		expect(sitemapPaths(LAYOUT, PROJECTS)).toEqual([
			'/',
			'/skills',
			'/projects',
			'/education',
			'/contact',
			'/legal',
			'/projects/alpha',
			'/projects/beta-tool',
		]);
	});

	it('writes absolute canonical URLs', () => {
		expect(buildSitemap(SITE_URL, ['/', '/projects/alpha'])).toBe(
			[
				'<?xml version="1.0" encoding="UTF-8"?>',
				'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
				'\t<url>\n\t\t<loc>https://www.example.com/</loc>\n\t</url>',
				'\t<url>\n\t\t<loc>https://www.example.com/projects/alpha</loc>\n\t</url>',
				'</urlset>',
				'',
			].join('\n'),
		);
	});

	it('announces the sitemap and keeps crawlers out of the API and the route data', () => {
		expect(buildRobots(SITE_URL)).toBe(
			'User-agent: *\nDisallow: /api/\nDisallow: /_data/\n\nSitemap: https://www.example.com/sitemap.xml\n',
		);
	});

	it('resolves paths on the site origin', () => {
		expect(absoluteUrl(SITE_URL, '/a b')).toBe('https://www.example.com/a%20b');
	});
});
