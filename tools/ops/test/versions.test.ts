import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse, parseAllDocuments } from 'yaml';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** The versions the project constraints pin. */
const PINNED = {
	node: '26.14.0',
	pnpm: '12.26.0',
	directus: '12.7.0',
	packages: {
		typescript: '7.0.2',
		react: '19.3.1',
		'react-dom': '19.3.1',
		vue: '3.5.47',
		three: '0.187.0',
	},
} as const;

const DIGEST = /@sha256:[0-9a-f]{64}$/;
const IGNORED_DIRECTORIES = new Set(['node_modules', '.git', '.claude', 'dist', 'build']);

function read(path: string): string {
	return readFileSync(join(repoRoot, path), 'utf8');
}

function files(directory: string, accept: (name: string) => boolean): string[] {
	const found: string[] = [];
	for (const entry of readdirSync(join(repoRoot, directory), { withFileTypes: true })) {
		if (IGNORED_DIRECTORIES.has(entry.name)) {
			continue;
		}
		const path = join(directory, entry.name);
		if (entry.isDirectory()) {
			found.push(...files(path, accept));
		} else if (accept(entry.name)) {
			found.push(path);
		}
	}
	return found;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The YAML documents of the lockfile: the package manager's own, then the workspace's. */
const lockfileDocuments = parseAllDocuments(read('pnpm-lock.yaml'))
	.map((document): unknown => document.toJS())
	.filter(isRecord);

const dockerfiles = files('.', (name) => name === 'Dockerfile');
const workflows = files('.github/workflows', (name) => name.endsWith('.yml'));
const shellScripts = files('.', (name) => name.endsWith('.sh'));

describe('toolchain', () => {
	it('pins Node.js and pnpm everywhere they are named', () => {
		const manifest = JSON.parse(read('package.json')) as Record<string, unknown>;
		expect(read('.node-version').trim()).toBe(PINNED.node);
		expect(manifest.engines).toEqual({ node: PINNED.node });
		expect(manifest.packageManager).toBe(`pnpm@${PINNED.pnpm}`);
		for (const workflow of workflows) {
			const env = (parse(read(workflow)) as { env?: Record<string, string> }).env;
			if (env?.PNPM_VERSION !== undefined) {
				expect(env.PNPM_VERSION, workflow).toBe(PINNED.pnpm);
			}
		}
		for (const dockerfile of dockerfiles) {
			for (const match of read(dockerfile).matchAll(/pnpm@(\S+)/g)) {
				expect(match[1], dockerfile).toBe(PINNED.pnpm);
			}
		}
	});

	it('keeps the pinned packages in the catalog', () => {
		const workspace = parse(read('pnpm-workspace.yaml')) as { catalog: Record<string, string> };
		expect(workspace.catalog).toMatchObject(PINNED.packages);
	});

	it('locks pnpm itself at its pin', () => {
		const root = lockfileDocuments
			.map((document) => (isRecord(document.importers) ? document.importers['.'] : undefined))
			.find((importer) => isRecord(importer) && 'packageManagerDependencies' in importer);
		expect(root).toMatchObject({
			packageManagerDependencies: { pnpm: { specifier: PINNED.pnpm, version: PINNED.pnpm } },
		});
	});

	it('resolves every direct dependency on a pinned package to its pin', () => {
		const lockfile = lockfileDocuments.find((document) => 'catalogs' in document);
		expect(lockfile).toBeDefined();
		const importers = isRecord(lockfile?.importers) ? lockfile.importers : {};
		let checked = 0;
		for (const [importer, value] of Object.entries(importers)) {
			if (!isRecord(value)) {
				continue;
			}
			for (const group of ['dependencies', 'devDependencies', 'peerDependencies']) {
				const dependencies = value[group];
				if (!isRecord(dependencies)) {
					continue;
				}
				for (const [name, pin] of Object.entries(PINNED.packages)) {
					const dependency = dependencies[name];
					if (!isRecord(dependency) || typeof dependency.version !== 'string') {
						continue;
					}
					expect(dependency.version.split('(')[0], `${importer} ${name}`).toBe(pin);
					checked += 1;
				}
			}
		}
		expect(checked).toBeGreaterThan(0);
	});
});

describe('images', () => {
	it('pins every base image by digest, Node.js and Directus at their versions', () => {
		expect(dockerfiles.length).toBeGreaterThan(0);
		for (const dockerfile of dockerfiles) {
			const text = read(dockerfile);
			for (const match of text.matchAll(/^ARG (\w+_IMAGE)=(\S+)$/gm)) {
				expect(match[2], `${dockerfile} ${match[1]}`).toMatch(DIGEST);
			}
			for (const match of text.matchAll(/^FROM (\S+)/gm)) {
				const image = match[1] ?? '';
				expect(image.startsWith('${') || DIGEST.test(image), `${dockerfile} FROM ${image}`).toBe(
					true,
				);
			}
			for (const match of text.matchAll(/\bnode:([\w.-]+)@/g)) {
				expect(match[1], dockerfile).toBe(`${PINNED.node}-slim`);
			}
		}
		expect(read('apps/directus/Dockerfile')).toMatch(
			new RegExp(`directus/directus:${PINNED.directus.replaceAll('.', '\\.')}@sha256:[0-9a-f]{64}`),
		);
	});

	it('uses one digest per base image across Dockerfiles', () => {
		const digests = new Map<string, Set<string>>();
		for (const dockerfile of dockerfiles) {
			for (const match of read(dockerfile).matchAll(/([\w./-]+:[\w.-]+)@(sha256:[0-9a-f]{64})/g)) {
				const image = match[1] ?? '';
				digests.set(image, (digests.get(image) ?? new Set()).add(match[2] ?? ''));
			}
		}
		for (const [image, values] of digests) {
			expect(values.size, image).toBe(1);
		}
	});

	it('pins the images of compose.yaml by digest, except the images it builds', () => {
		const compose = parse(read('compose.yaml')) as {
			services: Record<string, { image?: string; build?: unknown }>;
		};
		for (const [name, service] of Object.entries(compose.services)) {
			if (service.build !== undefined) {
				expect(service.image, name).toMatch(/^jonathan-about-[a-z]+:local$/);
			} else {
				expect(service.image, name).toMatch(DIGEST);
			}
		}
	});

	it('pins the tool images of workflows and scripts by digest', () => {
		const references: { file: string; image: string }[] = [];
		for (const workflow of workflows) {
			const env = (parse(read(workflow)) as { env?: Record<string, string> }).env ?? {};
			for (const [name, value] of Object.entries(env)) {
				if (name.endsWith('_IMAGE')) {
					references.push({ file: workflow, image: value });
				}
			}
		}
		for (const script of shellScripts) {
			for (const match of read(script).matchAll(/^\s*\w*image="?([^"\s]+)"?$/gim)) {
				references.push({ file: script, image: match[1] ?? '' });
			}
		}
		expect(references.map(({ file }) => file)).toEqual(
			expect.arrayContaining(['.github/workflows/ci.yml', 'scripts/gitleaks-staged.sh']),
		);
		const pinned = new Map<string, Set<string>>();
		for (const { file, image } of references) {
			expect(image, relative(repoRoot, join(repoRoot, file))).toMatch(DIGEST);
			const [name = '', digest = ''] = image.split('@');
			pinned.set(name, (pinned.get(name) ?? new Set()).add(digest));
		}
		for (const [name, digests] of pinned) {
			expect(digests.size, name).toBe(1);
		}
	});
});

describe('Playwright', () => {
	const PLAYWRIGHT_PACKAGES = ['@playwright/test', 'playwright', 'playwright-core'];
	const IMAGE = /mcr\.microsoft\.com\/playwright:v([\w.-]+?)-noble\b/g;

	/** Versions of the Playwright packages in the package lists of the lockfile. */
	function lockedVersions(): Set<string> {
		const packages = lockfileDocuments.flatMap((document) =>
			isRecord(document.packages) ? Object.keys(document.packages) : [],
		);
		const versions = new Set<string>();
		for (const key of packages) {
			const at = key.lastIndexOf('@');
			if (at > 0 && PLAYWRIGHT_PACKAGES.includes(key.slice(0, at))) {
				versions.add(key.slice(at + 1));
			}
		}
		return versions;
	}

	it('runs the browser tests in the image of the locked Playwright version', () => {
		const versions = lockedVersions();
		expect([...versions], 'one locked version of the Playwright packages').toHaveLength(1);
		const [locked] = versions;

		const declared = files('.', (name) => name === 'package.json').flatMap((manifest) => {
			const { devDependencies = {}, dependencies = {} } = JSON.parse(read(manifest)) as {
				devDependencies?: Record<string, string>;
				dependencies?: Record<string, string>;
			};
			const version = devDependencies['@playwright/test'] ?? dependencies['@playwright/test'];
			return version === undefined ? [] : [{ manifest, version }];
		});
		expect(declared.length).toBeGreaterThan(0);
		for (const { manifest, version } of declared) {
			expect(version, manifest).toBe(locked);
		}

		const documents = files('.', (name) => name.endsWith('.md') && name !== 'PROGRESS.md');
		const references = [...shellScripts, ...documents].flatMap((file) =>
			[...read(file).matchAll(IMAGE)].map((match) => ({ file, tag: match[1] })),
		);
		expect(references.map(({ file }) => file)).toEqual(
			expect.arrayContaining([
				'apps/web/e2e/container.sh',
				'packages/intro/e2e/container.sh',
				'packages/sound/e2e/container.sh',
			]),
		);
		for (const { file, tag } of references) {
			expect(tag, file).toBe(locked);
		}
	});

	it('gets its own Dependabot pull request, in which the image is updated with it', () => {
		const config = parse(read('.github/dependabot.yml')) as {
			updates: { 'package-ecosystem': string; groups?: Record<string, { patterns?: string[] }> }[];
		};
		const npm = config.updates.find((update) => update['package-ecosystem'] === 'npm');
		const groups = Object.entries(npm?.groups ?? {});
		expect(groups[0]?.[0], 'the first group, which a Playwright update joins').toBe('playwright');
		expect(groups[0]?.[1].patterns).toEqual(PLAYWRIGHT_PACKAGES);
	});
});

describe('workflows', () => {
	it('pins every action by commit', () => {
		for (const workflow of workflows) {
			for (const match of read(workflow).matchAll(/uses:\s*(\S+)/g)) {
				const action = match[1] ?? '';
				if (action.startsWith('./')) {
					continue;
				}
				expect(action, workflow).toMatch(/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/);
			}
		}
	});
});
