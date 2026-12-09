/**
 * Search engine metadata of each page, resolved on the server from the
 * `pages` and `projects` SEO fields with the `site_settings` defaults, and
 * the sitemap and robots.txt.
 */

import type { LayoutContent, MediaFile, ProjectContent } from '../lib/content.ts';
import { DATA_PATH_PREFIX } from '../lib/route-data.ts';
import { mediaPath, PAGE_ROUTES, type PageRoute, projectPath } from '../lib/routes.ts';
import { absoluteUrl, type PageSeo, type ShareImage } from '../lib/seo.ts';
import { SHARE_IMAGE_SIZE } from './media.server.ts';

export interface SeoContext {
	/** Canonical origin of the website. */
	readonly siteUrl: string;
	readonly layout: LayoutContent;
	readonly preview: boolean;
}

function shareImage(context: SeoContext, file: MediaFile | null): ShareImage | null {
	const image = file ?? context.layout.site.defaultShareImage;
	if (image === null) {
		return null;
	}
	return {
		url: absoluteUrl(context.siteUrl, mediaPath(image)),
		width: SHARE_IMAGE_SIZE.width,
		height: SHARE_IMAGE_SIZE.height,
		type: 'image/jpeg',
		alt: context.layout.site.name,
	};
}

function nonEmpty(value: string, fallback: string): string {
	return value.trim() === '' ? fallback : value;
}

/** Metadata of one of the pages of `PAGE_ROUTES`. */
export function pageSeo(context: SeoContext, route: PageRoute): PageSeo {
	const { site } = context.layout;
	const page = context.layout.pages.find((entry) => entry.route === route);
	return {
		title: nonEmpty(page?.seoTitle ?? '', site.defaultTitle),
		description: nonEmpty(page?.seoDescription ?? '', site.defaultDescription),
		canonicalUrl: absoluteUrl(context.siteUrl, route),
		image: shareImage(context, page?.shareImage ?? null),
		siteName: site.name,
		xCreator: site.xCreator,
		noindex: context.preview,
	};
}

/** Metadata of a project page; its share image is that of `/projects`. */
export function projectSeo(context: SeoContext, project: ProjectContent): PageSeo {
	const { site } = context.layout;
	const projectsPage = context.layout.pages.find((entry) => entry.route === '/projects');
	return {
		title: nonEmpty(project.seoTitle, nonEmpty(project.title, site.defaultTitle)),
		description: nonEmpty(project.seoDescription, site.defaultDescription),
		canonicalUrl: absoluteUrl(context.siteUrl, projectPath(project.slug)),
		image: shareImage(context, projectsPage?.shareImage ?? null),
		siteName: site.name,
		xCreator: site.xCreator,
		noindex: context.preview,
	};
}

function escapeXml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&apos;');
}

/** Canonical paths of every page the website renders, in menu order, then the projects. */
export function sitemapPaths(layout: LayoutContent, projects: readonly ProjectContent[]): string[] {
	const routes = new Set<string>(layout.pages.map((page) => page.route));
	const pages = PAGE_ROUTES.filter((route) => routes.has(route));
	const ordered = layout.pages
		.map((page) => page.route)
		.filter((route) => pages.some((p) => p === route));
	return [...ordered, ...projects.map((project) => projectPath(project.slug))];
}

/** `sitemap.xml` of the canonical URLs. */
export function buildSitemap(siteUrl: string, paths: readonly string[]): string {
	const urls = paths
		.map((path) => `\t<url>\n\t\t<loc>${escapeXml(absoluteUrl(siteUrl, path))}</loc>\n\t</url>`)
		.join('\n');
	return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

/** `robots.txt`: everything but the API may be crawled; the sitemap is announced. */
export function buildRobots(siteUrl: string): string {
	const sitemap = absoluteUrl(siteUrl, '/sitemap.xml');
	return `User-agent: *\nDisallow: /api/\nDisallow: ${DATA_PATH_PREFIX}/\n\nSitemap: ${sitemap}\n`;
}
