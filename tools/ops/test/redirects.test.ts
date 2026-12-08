import { describe, expect, it } from 'vitest';
import { expandReplacement, REDIRECT_RULES, redirectTarget } from '../src/redirects.ts';

// biome-ignore lint/suspicious/noTemplateCurlyInString: `${1}` is Go replacement syntax.
const FIRST_GROUP = '${1}';
// biome-ignore lint/suspicious/noTemplateCurlyInString: `${2}` is Go replacement syntax.
const SECOND_GROUP = '${2}';

const SCHEMES = ['http', 'https'] as const;
const PORTS = ['', ':80', ':443', ':8443'] as const;
const PATHS_AND_QUERIES = [
	'',
	'/',
	'/skills',
	'/projects/suretbon',
	'/projects/?page=2',
	'/admin/content/pages?bookmark=1&sort=-date_updated',
	'/assets/6e35911c-26ca-4c2b-ad06-8437f380cf10?key=share',
	'/a%20b/c?q=%2F%3F&r=',
] as const;

function urls(host: string): { url: string; pathAndQuery: string }[] {
	return SCHEMES.flatMap((scheme) =>
		PORTS.flatMap((port) =>
			PATHS_AND_QUERIES.map((pathAndQuery) => ({
				url: `${scheme}://${host}${port}${pathAndQuery}`,
				pathAndQuery,
			})),
		),
	);
}

describe.each(REDIRECT_RULES)('redirect of $service', (current) => {
	const other = REDIRECT_RULES.filter((candidate) => candidate !== current);

	it('lists every alias once and never the canonical host', () => {
		expect(new Set(current.aliases).size).toBe(current.aliases.length);
		expect(current.aliases).not.toContain(current.canonicalHost);
	});

	it.each(current.aliases)('maps %s to the canonical host, path and query preserved', (alias) => {
		for (const { url, pathAndQuery } of urls(alias)) {
			expect(redirectTarget(current, url), url).toBe(
				`https://${current.canonicalHost}${pathAndQuery}`,
			);
		}
	});

	it('never matches its canonical host', () => {
		for (const { url } of urls(current.canonicalHost)) {
			expect(redirectTarget(current, url), url).toBeNull();
		}
	});

	it('never matches the hosts of the other service', () => {
		for (const otherRule of other) {
			for (const host of [otherRule.canonicalHost, ...otherRule.aliases]) {
				for (const { url } of urls(host)) {
					expect(redirectTarget(current, url), url).toBeNull();
				}
			}
		}
	});

	it('never matches hosts that only contain an alias', () => {
		const lookalikes = current.aliases.flatMap((alias) => [
			`evil-${alias}`,
			`evil.${alias}`,
			`${alias}.evil.example`,
			`${alias}evil.example`,
			alias.replaceAll('.', 'x'),
		]);
		for (const host of lookalikes) {
			for (const { url } of urls(host)) {
				expect(redirectTarget(current, url), url).toBeNull();
			}
		}
		expect(redirectTarget(current, `ftp://${current.aliases[0]}/`)).toBeNull();
		expect(redirectTarget(current, `https://${current.aliases[0]}:port/`)).toBeNull();
	});

	it('uses only syntax that RE2 and ECMAScript read the same way', () => {
		expect(current.regex).not.toMatch(/\(\?<?[=!]/);
		expect(current.regex).not.toMatch(/\\[1-9]|\\k</);
		expect(current.regex).not.toMatch(/\(\?<[A-Za-z]/);
		expect(current.regex.startsWith('^')).toBe(true);
		expect(current.regex.endsWith('$')).toBe(true);
		expect(current.replacement.replaceAll(FIRST_GROUP, '')).not.toContain('$');
	});
});

describe('expandReplacement', () => {
	it('expands groups that did not match to the empty string', () => {
		expect(
			expandReplacement(`https://example.com${FIRST_GROUP}`, ['https://alias', undefined]),
		).toBe('https://example.com');
		expect(expandReplacement(`${SECOND_GROUP}-${FIRST_GROUP}`, ['all', 'a', 'b'])).toBe('b-a');
	});
});
