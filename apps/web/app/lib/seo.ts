/**
 * Search engine and social metadata of a page: title, description, canonical
 * URL, Open Graph and X card, and the JSON-LD `Person` and `WebSite`. The
 * document renders the descriptors in `<head>` (`app/components/Meta.tsx`).
 */

/** Robots directive of pages that must not be indexed (preview mode, error pages). */
export const NOINDEX_CONTENT = 'noindex, nofollow';

/**
 * One element of `<head>`: `<title>`, `<meta name>`, `<meta property>`,
 * `<link>` or a JSON-LD `<script>`. The attributes are rendered in the order
 * of the object's keys.
 */
export type MetaDescriptor =
	| { readonly title: string }
	| { readonly name: string; readonly content: string }
	| { readonly property: string; readonly content: string }
	| { readonly tagName: 'link'; readonly rel: string; readonly href: string }
	| { readonly 'script:ld+json': Readonly<Record<string, unknown>> };

export interface ShareImage {
	/** Absolute URL of the image, on the website's origin. */
	readonly url: string;
	readonly width: number;
	readonly height: number;
	readonly type: string;
	readonly alt: string;
}

export interface PageSeo {
	readonly title: string;
	readonly description: string;
	/** Absolute canonical URL, or `null` for pages that must not be indexed. */
	readonly canonicalUrl: string | null;
	readonly image: ShareImage | null;
	readonly siteName: string;
	/** X handle of the author, with its `@`. */
	readonly xCreator: string;
	/** Adds `noindex` (preview mode, error pages). */
	readonly noindex: boolean;
}

/** Absolute URL of a path on the website. `siteUrl` is an origin without a trailing slash. */
export function absoluteUrl(siteUrl: string, path: string): string {
	return new URL(path, `${siteUrl}/`).href;
}

export function seoMeta(seo: PageSeo): MetaDescriptor[] {
	const descriptors: MetaDescriptor[] = [
		{ title: seo.title },
		{ name: 'description', content: seo.description },
		{ property: 'og:type', content: 'website' },
		{ property: 'og:site_name', content: seo.siteName },
		{ property: 'og:locale', content: 'en_US' },
		{ property: 'og:title', content: seo.title },
		{ property: 'og:description', content: seo.description },
		{ name: 'twitter:card', content: seo.image === null ? 'summary' : 'summary_large_image' },
		{ name: 'twitter:creator', content: seo.xCreator },
		{ name: 'twitter:title', content: seo.title },
		{ name: 'twitter:description', content: seo.description },
	];
	if (seo.canonicalUrl !== null) {
		descriptors.push(
			{ tagName: 'link', rel: 'canonical', href: seo.canonicalUrl },
			{ property: 'og:url', content: seo.canonicalUrl },
		);
	}
	if (seo.image !== null) {
		descriptors.push(
			{ property: 'og:image', content: seo.image.url },
			{ property: 'og:image:type', content: seo.image.type },
			{ property: 'og:image:width', content: String(seo.image.width) },
			{ property: 'og:image:height', content: String(seo.image.height) },
			{ property: 'og:image:alt', content: seo.image.alt },
			{ name: 'twitter:image', content: seo.image.url },
			{ name: 'twitter:image:alt', content: seo.image.alt },
		);
	}
	if (seo.noindex) {
		descriptors.push({ name: 'robots', content: NOINDEX_CONTENT });
	}
	return descriptors;
}

export interface StructuredDataInput {
	readonly siteUrl: string;
	readonly siteName: string;
	readonly description: string;
	readonly person: {
		readonly name: string;
		readonly jobTitle: string;
		readonly knowsAbout: readonly string[];
		readonly email: string;
		readonly telephone: string;
		/** Profiles of the person on other websites (`https:` contact links). */
		readonly sameAs: readonly string[];
	};
}

/** JSON-LD graph of the website and its owner. */
export function structuredData(input: StructuredDataInput): Record<string, unknown> {
	const home = absoluteUrl(input.siteUrl, '/');
	const personId = `${home}#person`;
	const person = {
		'@type': 'Person',
		'@id': personId,
		name: input.person.name,
		url: home,
		jobTitle: input.person.jobTitle,
		knowsAbout: input.person.knowsAbout,
		email: `mailto:${input.person.email}`,
		telephone: input.person.telephone,
		sameAs: input.person.sameAs,
	};
	return {
		'@context': 'https://schema.org',
		'@graph': [
			person,
			{
				'@type': 'WebSite',
				'@id': `${home}#website`,
				name: input.siteName,
				url: home,
				description: input.description,
				inLanguage: 'en',
				publisher: { '@id': personId },
			},
		],
	};
}

/**
 * Serialises JSON for a data block, `<script type="application/ld+json">` or
 * `<script type="application/json">`: `<`, `>`, `&` and the line separators
 * are escaped, so content can never close the script element.
 */
export function serialiseJsonForScript(value: unknown): string {
	return JSON.stringify(value)
		.replace(/</g, '\\u003c')
		.replace(/>/g, '\\u003e')
		.replace(/&/g, '\\u0026')
		.replace(/\u2028/g, '\\u2028')
		.replace(/\u2029/g, '\\u2029');
}
