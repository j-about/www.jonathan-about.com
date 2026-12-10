import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
	GOOGLE_DOMAINS,
	GOOGLE_DOMAINS_RETRIEVED,
	GOOGLE_DOMAINS_URL,
} from '../app/server/google-domains.server.ts';
import {
	parseGoogleDomains,
	renderGoogleDomainsModule,
	GOOGLE_DOMAINS_URL as SCRIPT_URL,
} from '../scripts/google-domains.ts';

describe('parseGoogleDomains', () => {
	it("keeps the domains of Google's list without their dot, in its order", () => {
		expect(parseGoogleDomains('.google.com\n.google.ad\n\n.google.co.uk\n.google.cat\n')).toEqual([
			'google.com',
			'google.ad',
			'google.co.uk',
			'google.cat',
		]);
	});

	it('rejects a line that is not a domain .google.<TLD>', () => {
		for (const line of [
			'.google.com/x',
			'*.google.fr',
			'google.fr',
			'.google.f',
			'.google.co.uk.evil',
			'.evil.com',
			'.google.FR',
			' .google.fr',
			".google.fr 'unsafe-eval'",
		]) {
			expect(() => parseGoogleDomains(`.google.com\n${line}\n`), line).toThrow(/Line 2 /);
		}
	});

	it('rejects a repeated domain and a list without google.com', () => {
		expect(() => parseGoogleDomains('.google.com\n.google.fr\n.google.fr\n')).toThrow(
			'Line 3 repeats google.fr',
		);
		expect(() => parseGoogleDomains('.google.fr\n')).toThrow('The list does not have google.com');
	});
});

describe('app/server/google-domains.server.ts', () => {
	it('is the module the script writes, from a list that passes its checks', () => {
		const source = readFileSync(
			new URL('../app/server/google-domains.server.ts', import.meta.url),
			'utf8',
		);
		expect(source).toBe(renderGoogleDomainsModule(GOOGLE_DOMAINS, GOOGLE_DOMAINS_RETRIEVED));
		expect(GOOGLE_DOMAINS_URL).toBe(SCRIPT_URL);
		expect(GOOGLE_DOMAINS_RETRIEVED).toMatch(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/);
		expect(parseGoogleDomains(GOOGLE_DOMAINS.map((domain) => `.${domain}`).join('\n'))).toEqual(
			GOOGLE_DOMAINS,
		);
		expect(GOOGLE_DOMAINS[0]).toBe('google.com');
	});
});
