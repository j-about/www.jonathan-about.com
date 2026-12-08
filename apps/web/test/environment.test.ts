import { describe, expect, it } from 'vitest';
import { parseBaseUrl, parseOrigin, readEnvironment } from '../app/server/environment.server.ts';
import { ConfigurationError } from '../app/server/errors.server.ts';

const DIRECTUS_TOKEN = 'a'.repeat(64);
const REVALIDATE_TOKEN = 'b'.repeat(64);
const PREVIEW_TOKEN = 'c'.repeat(64);

const VALID = {
	NODE_ENV: 'production',
	PORT: '3000',
	SITE_URL: 'https://www.example.com/',
	DIRECTUS_INTERNAL_URL: 'http://jonathan-about-directus:8055/',
	DIRECTUS_PUBLIC_URL: 'https://cms.example.com',
	DIRECTUS_TOKEN,
	REVALIDATE_TOKEN,
	PREVIEW_TOKEN,
} as const;

function configurationError(environment: Record<string, string | undefined>): ConfigurationError {
	try {
		readEnvironment(environment);
	} catch (error) {
		if (error instanceof ConfigurationError) {
			return error;
		}
		throw error;
	}
	throw new Error('readEnvironment accepted an invalid environment');
}

describe('readEnvironment', () => {
	it('reads and normalises a valid environment', () => {
		expect(readEnvironment(VALID)).toEqual({
			nodeEnv: 'production',
			port: 3000,
			siteUrl: 'https://www.example.com',
			directusInternalUrl: 'http://jonathan-about-directus:8055',
			directusPublicUrl: 'https://cms.example.com',
			directusToken: DIRECTUS_TOKEN,
			revalidateToken: REVALIDATE_TOKEN,
			previewToken: PREVIEW_TOKEN,
		});
	});

	it('reports every missing variable by name', () => {
		const error = configurationError({});
		expect(error.variables).toEqual([
			'NODE_ENV',
			'PORT',
			'SITE_URL',
			'DIRECTUS_INTERNAL_URL',
			'DIRECTUS_PUBLIC_URL',
			'DIRECTUS_TOKEN',
			'REVALIDATE_TOKEN',
			'PREVIEW_TOKEN',
		]);
		expect(error.message).toContain('PREVIEW_TOKEN is required');
	});

	it('reports invalid values by name, never by value', () => {
		const secret = 'ABCDEF'.repeat(11).slice(0, 64);
		const error = configurationError({
			...VALID,
			NODE_ENV: 'staging',
			PORT: '70000',
			SITE_URL: 'https://www.example.com/path',
			DIRECTUS_PUBLIC_URL: 'ftp://cms.example.com',
			DIRECTUS_TOKEN: secret,
			REVALIDATE_TOKEN: 'short',
		});
		expect(error.variables).toEqual([
			'NODE_ENV',
			'PORT',
			'SITE_URL',
			'DIRECTUS_PUBLIC_URL',
			'DIRECTUS_TOKEN',
			'REVALIDATE_TOKEN',
		]);
		for (const value of ['staging', '70000', '/path', 'ftp:', secret, 'short']) {
			expect(error.message).not.toContain(value);
		}
	});

	it('rejects tokens that are not 64 lowercase hexadecimal characters', () => {
		expect(configurationError({ ...VALID, PREVIEW_TOKEN: 'C'.repeat(64) }).variables).toEqual([
			'PREVIEW_TOKEN',
		]);
		expect(configurationError({ ...VALID, PREVIEW_TOKEN: 'c'.repeat(63) }).variables).toEqual([
			'PREVIEW_TOKEN',
		]);
	});
});

describe('URL parsing', () => {
	it('accepts origins without path, query or fragment', () => {
		expect(parseOrigin('https://www.example.com')).toBe('https://www.example.com');
		expect(parseOrigin('http://localhost:3000/')).toBe('http://localhost:3000');
		expect(parseOrigin('https://www.example.com/a')).toBeNull();
		expect(parseOrigin('https://www.example.com/?a=1')).toBeNull();
		expect(parseOrigin('https://user:pass@www.example.com')).toBeNull();
		expect(parseOrigin('javascript:alert(1)')).toBeNull();
	});

	it('keeps the path of base URLs without trailing slashes', () => {
		expect(parseBaseUrl('http://directus:8055/')).toBe('http://directus:8055');
		expect(parseBaseUrl('https://example.com/cms//')).toBe('https://example.com/cms');
		expect(parseBaseUrl('https://example.com/cms#x')).toBeNull();
	});
});
