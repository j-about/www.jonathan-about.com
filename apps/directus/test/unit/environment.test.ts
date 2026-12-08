import { describe, expect, it } from 'vitest';
import { normaliseBaseUrl, readRuntimeEnvironment } from '../../src/runtime/environment.ts';
import { ConfigurationError } from '../../src/runtime/errors.ts';

const token = (digit: string): string => digit.repeat(64);

const valid = {
	DB_CLIENT: 'pg',
	DB_HOST: 'jonathan-about-db',
	DB_PORT: '5432',
	DB_DATABASE: 'directus',
	DB_USER: 'directus',
	DB_PASSWORD: 'database-password',
	SITE_READER_TOKEN: token('a'),
	PREVIEW_TOKEN: token('b'),
	PREVIEW_BASE_URL: 'https://www.jonathan-about.com/',
	ADMIN_EMAIL: 'Contact@Jonathan-About.com',
};

function readError(environment: Record<string, string | undefined>): ConfigurationError {
	try {
		readRuntimeEnvironment(environment);
	} catch (error) {
		if (error instanceof ConfigurationError) {
			return error;
		}
		throw error;
	}
	throw new Error('The environment was accepted');
}

describe('readRuntimeEnvironment', () => {
	it('reads a complete environment', () => {
		expect(readRuntimeEnvironment(valid)).toEqual({
			database: {
				host: 'jonathan-about-db',
				port: 5432,
				database: 'directus',
				user: 'directus',
				password: 'database-password',
			},
			directusPort: 8055,
			siteReaderToken: token('a'),
			previewBaseUrl: 'https://www.jonathan-about.com',
			previewToken: token('b'),
			adminEmail: 'contact@jonathan-about.com',
			allowDestructiveSchema: false,
		});
	});

	it('reads the Directus port and the destructive schema switch', () => {
		const environment = readRuntimeEnvironment({
			...valid,
			PORT: '9000',
			DIRECTUS_ALLOW_DESTRUCTIVE_SCHEMA: 'true',
		});
		expect(environment.directusPort).toBe(9000);
		expect(environment.allowDestructiveSchema).toBe(true);
	});

	it('accepts a missing administrator e-mail', () => {
		expect(readRuntimeEnvironment({ ...valid, ADMIN_EMAIL: undefined }).adminEmail).toBeNull();
	});

	it('does not need ADMIN_PASSWORD', () => {
		expect(() => readRuntimeEnvironment({ ...valid, ADMIN_PASSWORD: undefined })).not.toThrow();
	});

	it('reports every invalid variable at once, by name only', () => {
		const error = readError({
			...valid,
			DB_CLIENT: 'mysql',
			DB_HOST: ' ',
			DB_PORT: '70000',
			PORT: 'eighty',
			SITE_READER_TOKEN: 'secret-reader-value',
			PREVIEW_TOKEN: token('B'),
			PREVIEW_BASE_URL: 'ftp://example.com',
			ADMIN_EMAIL: 'not-an-address',
			DIRECTUS_ALLOW_DESTRUCTIVE_SCHEMA: 'yes',
		});
		expect(error.variables).toEqual([
			'DB_CLIENT',
			'DB_HOST',
			'DB_PORT',
			'PORT',
			'SITE_READER_TOKEN',
			'PREVIEW_TOKEN',
			'PREVIEW_BASE_URL',
			'ADMIN_EMAIL',
			'DIRECTUS_ALLOW_DESTRUCTIVE_SCHEMA',
		]);
		expect(error.message).not.toContain('secret-reader-value');
		expect(error.message).not.toContain('database-password');
	});

	it('requires the database and token variables', () => {
		const error = readError({ DB_CLIENT: 'pg' });
		expect(error.variables).toEqual([
			'DB_HOST',
			'DB_DATABASE',
			'DB_USER',
			'DB_PASSWORD',
			'DB_PORT',
			'SITE_READER_TOKEN',
			'PREVIEW_TOKEN',
			'PREVIEW_BASE_URL',
		]);
	});
});

describe('normaliseBaseUrl', () => {
	it.each([
		['https://www.jonathan-about.com', 'https://www.jonathan-about.com'],
		['https://www.jonathan-about.com///', 'https://www.jonathan-about.com'],
		['http://localhost:3000/', 'http://localhost:3000'],
		['https://example.com/base/', 'https://example.com/base'],
	])('normalises %s', (input, expected) => {
		expect(normaliseBaseUrl(input)).toBe(expected);
	});

	it.each([
		'www.jonathan-about.com',
		'ftp://example.com',
		'https://example.com/?preview=1',
		'https://example.com/#top',
		'https://user:password@example.com',
	])('rejects %s', (input) => {
		expect(normaliseBaseUrl(input)).toBeNull();
	});
});
