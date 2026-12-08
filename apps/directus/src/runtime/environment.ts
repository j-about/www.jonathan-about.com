/**
 * Reads and validates the environment variables the startup runtime needs.
 *
 * Every problem is collected before failing, so that one run reports all the
 * variables to fix. Error messages name variables, never their values.
 */

import { ConfigurationError } from './errors.ts';

export interface DatabaseSettings {
	readonly host: string;
	readonly port: number;
	readonly database: string;
	readonly user: string;
	readonly password: string;
}

export interface RuntimeEnvironment {
	readonly database: DatabaseSettings;
	/** Port Directus listens on inside the container. */
	readonly directusPort: number;
	/** Static token of the `site-reader` user. */
	readonly siteReaderToken: string;
	/** Origin (and optional base path) of the website, without a trailing slash. */
	readonly previewBaseUrl: string;
	/** Token the website accepts to enter preview mode. */
	readonly previewToken: string;
	/** E-mail of the administrator account created by the first bootstrap, lower-cased. */
	readonly adminEmail: string | null;
	/** Whether this deployment may apply schema changes that drop or alter data. */
	readonly allowDestructiveSchema: boolean;
}

type Environment = Readonly<Record<string, string | undefined>>;

/** 32 random bytes written as 64 lowercase hexadecimal characters. */
const HEX_SECRET = /^[0-9a-f]{64}$/;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parsePort(value: string): number | null {
	if (!/^[0-9]{1,5}$/.test(value)) {
		return null;
	}
	const port = Number(value);
	return port >= 1 && port <= 65_535 ? port : null;
}

/** Returns the URL without its trailing slashes, or `null` when it is not an absolute HTTP(S) URL without query or fragment. */
export function normaliseBaseUrl(value: string): string | null {
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		return null;
	}
	if (url.protocol !== 'http:' && url.protocol !== 'https:') {
		return null;
	}
	if (url.search !== '' || url.hash !== '' || url.username !== '' || url.password !== '') {
		return null;
	}
	return `${url.origin}${url.pathname}`.replace(/\/+$/, '');
}

export function readRuntimeEnvironment(environment: Environment): RuntimeEnvironment {
	const problems: string[] = [];
	const variables: string[] = [];

	const fail = (name: string, problem: string): void => {
		variables.push(name);
		problems.push(`${name} ${problem}`);
	};

	const required = (name: string): string => {
		const value = environment[name];
		if (value === undefined || value.trim() === '') {
			fail(name, 'is required');
			return '';
		}
		return value;
	};

	if (environment.DB_CLIENT !== 'pg') {
		fail('DB_CLIENT', 'must be pg');
	}

	const host = required('DB_HOST');
	const database = required('DB_DATABASE');
	const user = required('DB_USER');
	const password = required('DB_PASSWORD');

	const databasePortValue = required('DB_PORT');
	const databasePort = databasePortValue === '' ? null : parsePort(databasePortValue);
	if (databasePortValue !== '' && databasePort === null) {
		fail('DB_PORT', 'must be a TCP port number');
	}

	const directusPortValue = environment.PORT ?? '8055';
	const directusPort = parsePort(directusPortValue);
	if (directusPort === null) {
		fail('PORT', 'must be a TCP port number');
	}

	const siteReaderToken = required('SITE_READER_TOKEN');
	if (siteReaderToken !== '' && !HEX_SECRET.test(siteReaderToken)) {
		fail('SITE_READER_TOKEN', 'must be 64 lowercase hexadecimal characters');
	}

	const previewToken = required('PREVIEW_TOKEN');
	if (previewToken !== '' && !HEX_SECRET.test(previewToken)) {
		fail('PREVIEW_TOKEN', 'must be 64 lowercase hexadecimal characters');
	}

	const previewBaseUrlValue = required('PREVIEW_BASE_URL');
	const previewBaseUrl =
		previewBaseUrlValue === '' ? null : normaliseBaseUrl(previewBaseUrlValue.trim());
	if (previewBaseUrlValue !== '' && previewBaseUrl === null) {
		fail('PREVIEW_BASE_URL', 'must be an absolute http(s) URL without query string or fragment');
	}

	const adminEmailValue = environment.ADMIN_EMAIL?.trim() ?? '';
	if (adminEmailValue !== '' && !EMAIL.test(adminEmailValue)) {
		fail('ADMIN_EMAIL', 'must be an e-mail address');
	}

	const allowValue = environment.DIRECTUS_ALLOW_DESTRUCTIVE_SCHEMA ?? '';
	if (allowValue !== '' && allowValue !== 'true' && allowValue !== 'false') {
		fail('DIRECTUS_ALLOW_DESTRUCTIVE_SCHEMA', 'must be true, false or unset');
	}

	if (problems.length > 0 || databasePort === null || directusPort === null) {
		throw new ConfigurationError(`Invalid environment: ${problems.join('; ')}`, variables);
	}

	return {
		database: { host, port: databasePort, database, user, password },
		directusPort,
		siteReaderToken,
		previewBaseUrl: previewBaseUrl ?? '',
		previewToken,
		adminEmail: adminEmailValue === '' ? null : adminEmailValue.toLowerCase(),
		allowDestructiveSchema: allowValue === 'true',
	};
}
