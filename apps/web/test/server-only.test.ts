import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isServerOnlyModule, serverOnlyGuard } from '../vite-plugins/server-only.ts';

describe('isServerOnlyModule', () => {
	const root = '/repo/apps/web';

	it('recognises modules under app/server and *.server modules', () => {
		expect(isServerOnlyModule('/repo/apps/web/app/server/content.ts', root)).toBe(true);
		expect(isServerOnlyModule('/repo/apps/web/app/server/nested/a.ts?v=1', root)).toBe(true);
		expect(isServerOnlyModule('/repo/apps/web/app/lib/seo.server.ts', root)).toBe(true);
		expect(isServerOnlyModule('/repo/packages/x/src/db.server.tsx', root)).toBe(true);
	});

	it('leaves every other module to the client', () => {
		expect(isServerOnlyModule('/repo/apps/web/app/lib/seo.ts', root)).toBe(false);
		expect(isServerOnlyModule('/repo/apps/web/app/serverless.ts', root)).toBe(false);
		expect(isServerOnlyModule('/repo/apps/web/app/server-status.tsx', root)).toBe(false);
		expect(isServerOnlyModule('\0virtual:module', root)).toBe(false);
	});
});

describe('serverOnlyGuard', () => {
	let root = '';

	beforeAll(async () => {
		root = await mkdtemp(join(tmpdir(), 'server-only-'));
		await mkdir(join(root, 'app', 'server'), { recursive: true });
		await writeFile(join(root, 'app', 'server', 'secrets.ts'), 'export const token = "s";\n');
		await writeFile(join(root, 'app', 'reader.server.ts'), 'export const read = () => 1;\n');
		await writeFile(
			join(root, 'app', 'direct.ts'),
			'import { token } from "./server/secrets.ts";\nconsole.log(token);\n',
		);
		await writeFile(
			join(root, 'app', 'suffix.ts'),
			'import { read } from "./reader.server.ts";\nconsole.log(read());\n',
		);
		await writeFile(
			join(root, 'app', 'types.ts'),
			'import type { token } from "./server/secrets.ts";\nexport const value: typeof token = "s";\nconsole.log(value);\n',
		);
	});

	afterAll(async () => {
		await rm(root, { recursive: true, force: true });
	});

	function buildEntry(entry: string): Promise<unknown> {
		return build({
			root,
			configFile: false,
			logLevel: 'silent',
			plugins: [serverOnlyGuard()],
			build: { write: false, rolldownOptions: { input: join(root, 'app', entry) } },
		});
	}

	it('fails the client build on a module under app/server', async () => {
		await expect(buildEntry('direct.ts')).rejects.toThrow(
			/app\/server\/secrets\.ts is server-only and cannot be part of the client build \(imported by app\/direct\.ts\)/,
		);
	});

	it('fails the client build on a *.server module', async () => {
		await expect(buildEntry('suffix.ts')).rejects.toThrow(/app\/reader\.server\.ts is server-only/);
	});

	it('allows type-only imports', async () => {
		await expect(buildEntry('types.ts')).resolves.toBeDefined();
	});
});
