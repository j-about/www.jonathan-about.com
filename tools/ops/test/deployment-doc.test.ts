import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { APPLICATIONS, POLL_INTERVAL_MS } from '../src/deploy/applications.ts';
import { formatDokployVersion, MINIMUM_DOKPLOY_VERSION } from '../src/deploy/dokploy-version.ts';
import { REDIRECT_RULES } from '../src/redirects.ts';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const deployment = readFileSync(join(repoRoot, 'DEPLOYMENT.md'), 'utf8');

const SERVICES = [
	{ name: 'jonathan-about-directus', app: 'apps/directus' },
	{ name: 'jonathan-about-web', app: 'apps/web' },
] as const;

/** The text of a `##` section, up to the next `##` heading. */
function section(markdown: string, heading: string): string {
	const start = markdown.indexOf(`\n## ${heading}\n`);
	if (start === -1) {
		throw new Error(`DEPLOYMENT.md has no section "${heading}"`);
	}
	const next = markdown.indexOf('\n## ', start + 1);
	return markdown.slice(start, next === -1 ? undefined : next);
}

function codeBlocks(markdown: string, language: string): string[] {
	return [...markdown.matchAll(new RegExp(`\`\`\`${language}\\n([\\s\\S]*?)\\n\`\`\``, 'g'))].map(
		(match) => match[1] ?? '',
	);
}

const DURATION = /^(\d+)(ms|s|m)$/;
const NANOSECONDS = { ms: 1_000_000, s: 1_000_000_000, m: 60_000_000_000 } as const;

function nanoseconds(duration: string): number {
	const match = DURATION.exec(duration);
	if (match?.[1] === undefined || match[2] === undefined) {
		throw new Error(`Unsupported duration ${duration}`);
	}
	return Number(match[1]) * NANOSECONDS[match[2] as keyof typeof NANOSECONDS];
}

interface HealthCheck {
	Test: string[];
	Interval: number;
	Timeout: number;
	StartPeriod: number;
	Retries: number;
}

/** Reads the `HEALTHCHECK` instruction of a Dockerfile as Swarm health check fields. */
function dockerfileHealthCheck(dockerfile: string): HealthCheck {
	const match = /^HEALTHCHECK ((?:--[a-z-]+=\S+ )+)\\\n\s*CMD (\[.*\])$/m.exec(dockerfile);
	if (match?.[1] === undefined || match[2] === undefined) {
		throw new Error('No HEALTHCHECK with options and an exec-form CMD');
	}
	const options = new Map(
		[...match[1].matchAll(/--([a-z-]+)=(\S+)/g)].map((option) => [option[1], option[2] ?? '']),
	);
	const option = (name: string): string => {
		const found = options.get(name);
		if (found === undefined) {
			throw new Error(`HEALTHCHECK has no --${name}`);
		}
		return found;
	};
	const command = JSON.parse(match[2]) as string[];
	return {
		Test: ['CMD', ...command],
		Interval: nanoseconds(option('interval')),
		Timeout: nanoseconds(option('timeout')),
		StartPeriod: nanoseconds(option('start-period')),
		Retries: Number(option('retries')),
	};
}

function envExampleVariables(path: string): string[] {
	return readFileSync(path, 'utf8')
		.split('\n')
		.map((line) => /^([A-Z][A-Z0-9_]*)=/.exec(line)?.[1])
		.filter((name): name is string => name !== undefined)
		.sort();
}

function tableVariables(markdown: string): string[] {
	return [...markdown.matchAll(/^\| `([A-Z][A-Z0-9_]*)`/gm)].map((match) => match[1] ?? '').sort();
}

/** The `NAME=value` pairs of the `ENV` instructions of the final stage of a Dockerfile. */
function dockerfileEnvironment(dockerfile: string): Map<string, string> {
	const finalStage = dockerfile.slice(dockerfile.lastIndexOf('\nFROM '));
	const values = new Map<string, string>();
	for (const match of finalStage.matchAll(/^ENV ((?:.*\\\n)*.*)$/gm)) {
		for (const pair of (match[1] ?? '').replaceAll('\\\n', ' ').split(/\s+/)) {
			const [name, ...value] = pair.split('=');
			if (name !== undefined && name !== '' && value.length > 0) {
				values.set(name, value.join('='));
			}
		}
	}
	return values;
}

/** The `NAME=value` lines of a `.env.example`, by name. */
function envExampleValues(path: string): Map<string, string> {
	const values = new Map<string, string>();
	for (const line of readFileSync(path, 'utf8').split('\n')) {
		const match = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
		if (match?.[1] !== undefined) {
			values.set(match[1], match[2] ?? '');
		}
	}
	return values;
}

/** The environment variable table of a service in DEPLOYMENT.md. */
function serviceTable(service: string): string {
	const variables = section(deployment, 'Environment variables');
	const start = variables.indexOf(`### \`${service}\``);
	if (start === -1) {
		throw new Error(`DEPLOYMENT.md has no variable table for ${service}`);
	}
	const end = variables.indexOf('\n### ', start + 1);
	return variables.slice(start, end === -1 ? undefined : end);
}

interface EnvironmentRow {
	readonly name: string;
	/** The "Value" cell as written: a value in backticks, or words such as `unset`. */
	readonly value: string;
	readonly setBy: string;
}

/** The rows of an environment variable table. */
function environmentRows(table: string): EnvironmentRow[] {
	return table.split('\n').flatMap((line) => {
		const cells = line.split('|').map((cell) => cell.trim());
		const name = /^`([A-Z][A-Z0-9_]*)`$/.exec(cells[1] ?? '')?.[1];
		return name === undefined ? [] : [{ name, value: cells[3] ?? '', setBy: cells[6] ?? '' }];
	});
}

/** Variable and value of each row of an environment table that the image sets. */
function imageRows(table: string): Map<string, string> {
	const rows = new Map<string, string>();
	for (const { name, value, setBy } of environmentRows(table)) {
		const literal = /^`(.*)`$/.exec(value)?.[1];
		if (literal !== undefined && setBy === 'image') {
			rows.set(name, literal);
		}
	}
	return rows;
}

describe('DEPLOYMENT.md', () => {
	it('shows the redirect expressions and replacements of tools/ops', () => {
		const blocks = codeBlocks(section(deployment, 'Domains and redirects'), 'text');
		expect(blocks).toEqual(REDIRECT_RULES.flatMap((rule) => [rule.regex, rule.replacement]));
	});

	it('lists every alias of each service', () => {
		const domains = section(deployment, 'Domains and redirects');
		for (const rule of REDIRECT_RULES) {
			const row = domains.split('\n').find((line) => line.startsWith(`| \`${rule.service}\``));
			expect(row, rule.service).toBeDefined();
			const hosts = [...(row ?? '').matchAll(/`([a-z0-9.-]+\.[a-z]+)`/g)].map((match) => match[1]);
			expect(hosts).toEqual([rule.canonicalHost, ...rule.aliases]);
		}
	});

	for (const { name, app } of SERVICES) {
		const dockerfile = join(repoRoot, app, 'Dockerfile');
		it.skipIf(!existsSync(dockerfile))(`gives the health check of the ${name} Dockerfile`, () => {
			const json = codeBlocks(section(deployment, `\`${name}\``), 'json')[0];
			expect(json, `${name} health check JSON`).toBeDefined();
			expect(JSON.parse(json ?? '{}')).toEqual(
				dockerfileHealthCheck(readFileSync(dockerfile, 'utf8')),
			);
		});

		const example = join(repoRoot, app, '.env.example');
		it.skipIf(!existsSync(example))(
			`lists exactly the variables of the ${name} .env.example`,
			() => {
				const variables = section(deployment, 'Environment variables');
				const start = variables.indexOf(`### \`${name}\``);
				expect(start, name).toBeGreaterThan(-1);
				const end = variables.indexOf('\n### ', start + 1);
				const table = variables.slice(start, end === -1 ? undefined : end);
				expect(tableVariables(table)).toEqual(envExampleVariables(example));
			},
		);

		it.skipIf(!existsSync(example))(
			`leaves unset in the ${name} .env.example the variables Jonathan sets`,
			() => {
				const values = envExampleValues(example);
				for (const row of environmentRows(serviceTable(name))) {
					if (row.setBy === 'Jonathan') {
						expect(row.value, row.name).toBe('unset');
						expect(values.get(row.name), `${row.name} in ${app}/.env.example`).toBe('');
					}
				}
			},
		);
	}

	it('never has the deployment session set DIRECTUS_ALLOW_DESTRUCTIVE_SCHEMA', () => {
		const row = environmentRows(serviceTable('jonathan-about-directus')).find(
			({ name }) => name === 'DIRECTUS_ALLOW_DESTRUCTIVE_SCHEMA',
		);
		expect(row?.setBy).toBe('Jonathan');
	});

	it('lists as "image" exactly the variables the Directus image sets, with their values', () => {
		const image = dockerfileEnvironment(
			readFileSync(join(repoRoot, 'apps/directus/Dockerfile'), 'utf8'),
		);
		expect(image.get('LOGGER_HTTP_AUTO_LOGGING')).toBe('false');
		expect(image.get('HEALTHCHECK_ENABLED')).toBe('false');
		expect(Object.fromEntries(imageRows(serviceTable('jonathan-about-directus')))).toEqual(
			Object.fromEntries(image),
		);
		const example = envExampleValues(join(repoRoot, 'apps/directus/.env.example'));
		for (const [name, value] of image) {
			expect(example.get(name), `${name} in apps/directus/.env.example`).toBe(value);
		}
	});

	it('gives the Dokploy release, the polling interval and the timeouts of the deploy job', () => {
		const prose = (heading: string) => section(deployment, heading).replace(/\s+/g, ' ');
		const minimum = formatDokployVersion(MINIMUM_DOKPLOY_VERSION);
		expect(prose('Services')).toContain(`on Dokploy ${minimum} or later`);
		const releaseFlow = prose('Release flow');
		expect(releaseFlow).toContain(`when Dokploy is older than ${minimum}`);
		expect(releaseFlow).toContain(`From release ${minimum}, Dokploy deploys`);
		expect(releaseFlow).toContain(`every ${String(POLL_INTERVAL_MS / 1000)} seconds`);
		const [directus, web] = APPLICATIONS;
		expect(directus?.service).toBe('jonathan-about-directus');
		expect(releaseFlow).toContain(
			`for at most ${String((directus?.timeoutMs ?? 0) / 60_000)} minutes for Directus and ${String((web?.timeoutMs ?? 0) / 60_000)} minutes for the website`,
		);
	});

	it('gives a History Change trigger only to tags that fire once per event', () => {
		const steps = section(deployment, 'Manual steps for Jonathan').replace(/\s+/g, ' ');
		const tagManager = steps.slice(steps.indexOf(' 4. '), steps.indexOf(' 5. '));
		const sentences = tagManager
			.split(/(?<=[.;]) /)
			.filter((text) => text.includes('History Change'));
		expect(sentences.length).toBeGreaterThan(0);
		for (const sentence of sentences) {
			expect(sentence).toContain('`Once per event`');
			expect(sentence).not.toMatch(/firing option `Once per page`/);
		}
		expect(tagManager).toContain('Give the Google tag the tag firing option `Once per page`');
		expect(tagManager).toContain('`Page changes based on browser history events`');
	});

	it('gives the same update and rollback order to both services', () => {
		const blocks = codeBlocks(section(deployment, '`jonathan-about-directus`'), 'json').map(
			(block) => JSON.parse(block) as Record<string, unknown>,
		);
		expect(blocks.slice(1).map((block) => block.Order)).toEqual(['start-first', 'start-first']);
		expect(blocks[1]?.FailureAction).toBe('rollback');
	});
});
