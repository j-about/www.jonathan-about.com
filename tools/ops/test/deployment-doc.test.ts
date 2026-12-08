import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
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
	}

	it('gives the same update and rollback order to both services', () => {
		const blocks = codeBlocks(section(deployment, '`jonathan-about-directus`'), 'json').map(
			(block) => JSON.parse(block) as Record<string, unknown>,
		);
		expect(blocks.slice(1).map((block) => block.Order)).toEqual(['start-first', 'start-first']);
		expect(blocks[1]?.FailureAction).toBe('rollback');
	});
});
