/**
 * Permanent redirects from the alias domains to the canonical host of each
 * service. Each rule is one Dokploy redirect, which Dokploy turns into a
 * Traefik `redirectRegex` middleware. Traefik matches the expression against
 * the full request URL (`scheme://host[:port]/path?query`) with Go's `regexp`
 * package (RE2 syntax) and expands `${1}` in the replacement with the first
 * capture group, here the path and query.
 */

export interface RedirectRule {
	/** Service name in Dokploy and in `compose.yaml`. */
	readonly service: 'jonathan-about-web' | 'jonathan-about-directus';
	readonly canonicalHost: string;
	readonly aliases: readonly string[];
	/** Expression entered in Dokploy, in the syntax shared by RE2 and ECMAScript. */
	readonly regex: string;
	/** Replacement entered in Dokploy, in Go template syntax. */
	readonly replacement: string;
}

export const REDIRECT_RULES: readonly RedirectRule[] = [
	{
		service: 'jonathan-about-web',
		canonicalHost: 'www.jonathan-about.com',
		aliases: [
			'jonathan-about.com',
			'jonathanabout.com',
			'www.jonathanabout.com',
			'jonathan-about.fr',
			'www.jonathan-about.fr',
			'jonathanabout.fr',
			'www.jonathanabout.fr',
		],
		regex: String.raw`^https?://(?:jonathan-about\.com|(?:www\.)?jonathan-about\.fr|(?:www\.)?jonathanabout\.(?:com|fr))(?::\d+)?(/.*)?$`,
		// biome-ignore lint/suspicious/noTemplateCurlyInString: `${1}` is Go replacement syntax.
		replacement: 'https://www.jonathan-about.com${1}',
	},
	{
		service: 'jonathan-about-directus',
		canonicalHost: 'directus.jonathan-about.com',
		aliases: [
			'www.directus.jonathan-about.com',
			'directus.jonathanabout.com',
			'www.directus.jonathanabout.com',
			'directus.jonathan-about.fr',
			'www.directus.jonathan-about.fr',
			'directus.jonathanabout.fr',
			'www.directus.jonathanabout.fr',
		],
		regex: String.raw`^https?://(?:www\.directus\.jonathan-about\.com|(?:www\.)?directus\.jonathan-about\.fr|(?:www\.)?directus\.jonathanabout\.(?:com|fr))(?::\d+)?(/.*)?$`,
		// biome-ignore lint/suspicious/noTemplateCurlyInString: `${1}` is Go replacement syntax.
		replacement: 'https://directus.jonathan-about.com${1}',
	},
];

const REPLACEMENT_REFERENCE = /\$\{(\d+)\}/g;

/**
 * Expands a Go replacement template that refers to groups as `${n}`, the only
 * form the rules use: a group that did not take part in the match expands to
 * the empty string, as in Go's `Regexp.Expand`.
 */
export function expandReplacement(
	template: string,
	groups: readonly (string | undefined)[],
): string {
	return template.replace(REPLACEMENT_REFERENCE, (_reference, index: string) => {
		return groups[Number(index)] ?? '';
	});
}

/**
 * Applies a rule the way Traefik's `redirectRegex` does: the URL is redirected
 * only when the expression matches it, to the expanded replacement.
 */
export function redirectTarget(rule: RedirectRule, url: string): string | null {
	const match = new RegExp(rule.regex).exec(url);
	if (match === null) {
		return null;
	}
	return expandReplacement(rule.replacement, [...match]);
}
