/**
 * Elements of `<head>` that depend on the location: the metadata of the page,
 * or the title and `noindex` of the 404, 503 and 500 pages.
 */

import type { RouteData } from './route-data.ts';
import { type MetaDescriptor, NOINDEX_CONTENT, seoMeta } from './seo.ts';

function errorHead(title: string): MetaDescriptor[] {
	return [{ title }, { name: 'robots', content: NOINDEX_CONTENT }];
}

export function routeHead({ layout, page }: RouteData): MetaDescriptor[] {
	const siteName = layout?.siteName ?? '';
	const suffix = siteName === '' ? '' : ` | ${siteName}`;
	switch (page.kind) {
		case 'page':
			return page.data.route === 'home'
				? [...seoMeta(page.data.seo), { 'script:ld+json': page.data.structuredData }]
				: seoMeta(page.data.seo);
		case 'not-found':
			return errorHead(`${page.command}: ${layout?.chrome.labels.notFound ?? ''}${suffix}`);
		case 'unavailable':
			return errorHead(`503: service unavailable${suffix}`);
		case 'error':
			return errorHead(`500: internal error${suffix}`);
	}
}
