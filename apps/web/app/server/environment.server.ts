/**
 * Reads and validates the environment variables of the website server.
 *
 * Every problem is collected before failing, so that one start reports all
 * the variables to fix. Messages name variables, never their values.
 */

import { ConfigurationError } from './errors.server.ts';

export type NodeEnvironment = 'production' | 'development' | 'test';

export interface WebEnvironment {
	readonly nodeEnv: NodeEnvironment;
	/** TCP port the HTTP server listens on. */
	readonly port: number;
	/** Canonical origin of the website, without a trailing slash (`https://www.jonathan-about.com`). */
	readonly siteUrl: string;
	/** Base URL of Directus on the internal network, without a trailing slash. */
	readonly directusInternalUrl: string;
	/** Public origin of the Directus Studio: the only origin allowed to frame the website. */
	readonly directusPublicUrl: string;
	/** Static token of the read-only `site-reader` user. */
	readonly directusToken: string;
	/** Bearer token of `POST /api/revalidate`. */
	readonly revalidateToken: string;
	/** Token of the preview entry point `/api/preview/<token>/<path>`. */
	readonly previewToken: string;
}

/** The secrets of `environment`, which no logged path holds (`loggablePath`, `log.server.ts`). */
export function environmentSecrets(environment: WebEnvironment): readonly string[] {
	return [environment.directusToken, environment.revalidateToken, environment.previewToken];
}

type Environment = Readonly<Record<string, string | undefined>>;

/** 32 random bytes written as 64 lowercase hexadecimal characters. */
const HEX_SECRET = /^[0-9a-f]{64}$/;

const NODE_ENVIRONMENTS: readonly NodeEnvironment[] = ['production', 'development', 'test'];

function isNodeEnvironment(value: string): value is NodeEnvironment {
	return NODE_ENVIRONMENTS.some((candidate) => candidate === value);
}

function parseHttpUrl(value: string): URL | null {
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
	return url;
}

/** Returns the origin of an absolute http(s) URL that has no path, query or fragment; `null` otherwise. */
export function parseOrigin(value: string): string | null {
	const url = parseHttpUrl(value.trim());
	if (url === null || url.pathname !== '/') {
		return null;
	}
	return url.origin;
}

/** Returns an absolute http(s) URL without its trailing slashes; `null` when it has a query, a fragment or credentials. */
export function parseBaseUrl(value: string): string | null {
	const url = parseHttpUrl(value.trim());
	if (url === null) {
		return null;
	}
	return `${url.origin}${url.pathname}`.replace(/\/+$/, '');
}

function parsePort(value: string): number | null {
	if (!/^[0-9]{1,5}$/.test(value)) {
		return null;
	}
	const port = Number(value);
	return port >= 1 && port <= 65_535 ? port : null;
}

export function readEnvironment(environment: Environment): WebEnvironment {
	const problems: string[] = [];
	const variables: string[] = [];

	const fail = (name: string, problem: string): void => {
		variables.push(name);
		problems.push(`${name} ${problem}`);
	};

	const required = (name: string): string | null => {
		const value = environment[name];
		if (value === undefined || value.trim() === '') {
			fail(name, 'is required');
			return null;
		}
		return value;
	};

	const validated = <T>(
		name: string,
		problem: string,
		parse: (value: string) => T | null,
	): T | null => {
		const value = required(name);
		if (value === null) {
			return null;
		}
		const parsed = parse(value);
		if (parsed === null) {
			fail(name, problem);
		}
		return parsed;
	};

	const nodeEnv = validated('NODE_ENV', 'must be production, development or test', (value) =>
		isNodeEnvironment(value) ? value : null,
	);
	const port = validated('PORT', 'must be a TCP port number', parsePort);
	const siteUrl = validated(
		'SITE_URL',
		'must be an absolute http(s) origin without path, query or fragment',
		parseOrigin,
	);
	const directusInternalUrl = validated(
		'DIRECTUS_INTERNAL_URL',
		'must be an absolute http(s) URL without query, fragment or credentials',
		parseBaseUrl,
	);
	const directusPublicUrl = validated(
		'DIRECTUS_PUBLIC_URL',
		'must be an absolute http(s) origin without path, query or fragment',
		parseOrigin,
	);
	const secret = (value: string): string | null => (HEX_SECRET.test(value) ? value : null);
	const secretProblem = 'must be 64 lowercase hexadecimal characters';
	const directusToken = validated('DIRECTUS_TOKEN', secretProblem, secret);
	const revalidateToken = validated('REVALIDATE_TOKEN', secretProblem, secret);
	const previewToken = validated('PREVIEW_TOKEN', secretProblem, secret);

	if (
		nodeEnv === null ||
		port === null ||
		siteUrl === null ||
		directusInternalUrl === null ||
		directusPublicUrl === null ||
		directusToken === null ||
		revalidateToken === null ||
		previewToken === null
	) {
		throw new ConfigurationError(`Invalid environment: ${problems.join('; ')}`, variables);
	}

	return {
		nodeEnv,
		port,
		siteUrl,
		directusInternalUrl,
		directusPublicUrl,
		directusToken,
		revalidateToken,
		previewToken,
	};
}
