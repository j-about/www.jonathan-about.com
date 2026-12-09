/**
 * Startup of the Directus image against a real PostgreSQL database: first
 * boot and seed, the place of a new education entry, the cache invalidation
 * flow on a change and on a reordering, the refusal of intro settings that
 * break their limits, restart without ADMIN_PASSWORD, concurrent startups and
 * the refusal of destructive schema changes.
 *
 * Requires Docker and the image named by DIRECTUS_IMAGE (by default
 * `jonathan-about-directus:local`, built by `docker compose build`).
 */

import { chmod, cp, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SERVICE_ACCOUNT } from '../../src/runtime/service-account.ts';
import { schemaDirectory } from '../../src/runtime/sync-files.ts';
import { Stack } from './docker.ts';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

const STARTUP_TIMEOUT_MS = 240_000;

/** Primary key of the cache invalidation flow in the versioned configuration. */
const CACHE_FLOW_ID = '4d0bc351-77e8-4bd9-9cb5-da3c70e270a0';

function messages(records: readonly Record<string, unknown>[]): unknown[] {
	return records.map((record) => record.msg);
}

async function expectNoSecretInLogs(stack: Stack, container: string): Promise<void> {
	const logs = await stack.logs(container);
	for (const [name, value] of Object.entries(stack.secrets)) {
		expect(logs.includes(value), `${name} appears in the logs of ${container}`).toBe(false);
	}
}

/** Signs in as the administrator and returns an access token. */
async function adminToken(stack: Stack, container: string): Promise<string> {
	const response = await fetch(`${await stack.baseUrl(container)}/auth/login`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ email: 'admin@example.com', password: stack.secrets.adminPassword }),
	});
	expect(response.status).toBe(200);
	return ((await response.json()) as { data: { access_token: string } }).data.access_token;
}

/** Polls `read` until it returns true or `timeoutMs` has elapsed, and returns its last result. */
async function eventually(read: () => Promise<boolean>, timeoutMs: number): Promise<boolean> {
	const deadline = Date.now() + timeoutMs;
	for (;;) {
		if (await read()) {
			return true;
		}
		if (Date.now() >= deadline) {
			return false;
		}
		await new Promise((resolve) => setTimeout(resolve, 250));
	}
}

async function readItems(
	stack: Stack,
	container: string,
	path: string,
	token?: string,
): Promise<Response> {
	const headers: Record<string, string> =
		token === undefined ? {} : { authorization: `Bearer ${token}` };
	return fetch(`${await stack.baseUrl(container)}${path}`, { headers });
}

describe('first boot, then restart without ADMIN_PASSWORD', () => {
	const stack = new Stack();

	beforeAll(async () => {
		await stack.start();
	}, 120_000);

	afterAll(async () => {
		await stack.dispose();
	}, 60_000);

	it(
		'installs, configures and seeds an empty database',
		async () => {
			const container = await stack.startDirectus({ name: 'first', withAdminPassword: true });
			expect(await stack.waitForHealth(container, STARTUP_TIMEOUT_MS)).toBe('healthy');

			const records = await stack.startupRecords(container);
			expect(messages(records)).toEqual(
				expect.arrayContaining([
					'Startup lock acquired',
					'Versioned configuration applied',
					'Directus is configured and seeded',
				]),
			);
			expect(records.filter((record) => record.msg === 'Seed imported')).toHaveLength(9);

			const pages = await readItems(
				stack,
				container,
				'/items/pages?fields=route&sort=sort',
				stack.secrets.siteReaderToken,
			);
			expect(pages.status).toBe(200);
			expect(
				((await pages.json()) as { data: { route: string }[] }).data.map((page) => page.route),
			).toEqual(['/', '/skills', '/projects', '/education', '/contact', '/legal']);
			expect((await readItems(stack, container, '/items/pages')).status).toBe(403);
			expect(
				(await readItems(stack, container, '/users', stack.secrets.siteReaderToken)).status,
			).toBe(403);

			const token = await adminToken(stack, container);
			const update = await fetch(`${await stack.baseUrl(container)}/items/profile`, {
				method: 'PATCH',
				headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
				body: JSON.stringify({ full_name: (await stack.sql('SELECT full_name FROM profile'))[0] }),
			});
			expect(update.status).toBe(200);
			const flowRuns = `SELECT count(*) FROM directus_activity a JOIN directus_flows f ON f.id::text = a.item
				WHERE a.collection = 'directus_flows' AND a.action = 'run' AND f.id = '${CACHE_FLOW_ID}'`;
			expect(
				await eventually(async () => (await stack.sql(flowRuns))[0] !== '0', 10_000),
				'the cache invalidation flow runs on the first content change after a first boot',
			).toBe(true);

			const seededEducation = await stack.sql('SELECT id FROM education ORDER BY sort, id');
			const createEducation = async (months: {
				start_month: string;
				end_month: string | null;
			}): Promise<string> => {
				const response = await fetch(`${await stack.baseUrl(container)}/items/education`, {
					method: 'POST',
					headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
					body: JSON.stringify({
						school: 'Integration school',
						degree: 'Degree',
						field_of_study: 'Field',
						...months,
					}),
				});
				expect(response.status).toBe(200);
				return String(((await response.json()) as { data: { id: number } }).data.id);
			};
			const newest = await createEducation({ start_month: '2030-09', end_month: null });
			const oldest = await createEducation({ start_month: '2001-09', end_month: '2002-06' });
			expect(
				await stack.sql('SELECT id, sort FROM education ORDER BY sort, id'),
				'a new education entry takes the place of its dates, most recent first',
			).toEqual([newest, ...seededEducation, oldest].map((id, index) => `${id}\t${index + 1}`));
			for (const id of [newest, oldest]) {
				const deleted = await fetch(`${await stack.baseUrl(container)}/items/education/${id}`, {
					method: 'DELETE',
					headers: { authorization: `Bearer ${token}` },
				});
				expect(deleted.status).toBe(204);
			}

			const [firstEducation, , lastEducation] = seededEducation;
			const sortRuns = `SELECT count(*) FROM directus_revisions
				WHERE collection = 'directus_flows' AND item = '${CACHE_FLOW_ID}'
				AND data::jsonb #>> '{data,$trigger,event}' = 'items.sort'`;
			expect(await stack.sql(sortRuns)).toEqual(['0']);
			const sorted = await fetch(`${await stack.baseUrl(container)}/utils/sort/education`, {
				method: 'POST',
				headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
				body: JSON.stringify({ item: Number(lastEducation), to: Number(firstEducation) }),
			});
			expect(sorted.status).toBe(200);
			expect(await stack.sql('SELECT id FROM education ORDER BY sort, id LIMIT 1')).toEqual([
				lastEducation,
			]);
			expect(
				await eventually(async () => (await stack.sql(sortRuns))[0] === '1', 10_000),
				'the cache invalidation flow runs when a list is reordered by drag and drop',
			).toBe(true);

			const storedMessages = await stack.sql('SELECT boot_messages FROM intro_settings');
			const refused = await fetch(`${await stack.baseUrl(container)}/items/intro_settings`, {
				method: 'PATCH',
				headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
				body: JSON.stringify({
					boot_messages: [{ text: 'Trace program: running', char_interval_ms: 20, hold_ms: -5 }],
				}),
			});
			expect(refused.status).toBe(400);
			expect(await refused.json()).toMatchObject({
				errors: [
					{
						extensions: {
							code: 'FAILED_VALIDATION',
							field: 'boot_messages',
							path: [0, 'hold_ms'],
							type: 'gte',
							valid: 0,
						},
					},
				],
			});
			expect(await stack.sql('SELECT boot_messages FROM intro_settings')).toEqual(storedMessages);

			const settings = await stack.sql(
				"SELECT preview_base_url, visual_editor_urls->0->>'url' FROM directus_settings",
			);
			const previewUrl = `http://localhost:3000/api/preview/${stack.secrets.previewToken}`;
			expect(settings).toEqual([`${previewUrl}\t${previewUrl}/`]);

			await expectNoSecretInLogs(stack, container);
			await stack.stop(container);
			await stack.remove(container);
		},
		STARTUP_TIMEOUT_MS + 60_000,
	);

	it('leaves the service account suspended, without token or password', async () => {
		const rows = await stack.sql(
			`SELECT status, token IS NULL, password IS NULL, email IS NULL FROM directus_users WHERE id = '${SERVICE_ACCOUNT.userId}'`,
		);
		expect(rows).toEqual(['suspended\tt\tt\tt']);
	});

	it('uses one Studio seat, the administrator', async () => {
		const rows = await stack.sql(`
			SELECT u.email FROM directus_users u
			WHERE u.status = 'active' AND EXISTS (
				SELECT 1 FROM directus_access a JOIN directus_policies p ON p.id = a.policy
				WHERE (a."user" = u.id OR a.role = u.role) AND (p.app_access OR p.admin_access)
			)`);
		expect(rows).toEqual(['admin@example.com']);
	});

	it(
		're-applies the configuration without ADMIN_PASSWORD and keeps Studio edits',
		async () => {
			await stack.sql(
				`UPDATE pages SET seo_title = 'Edited in the Studio' WHERE route = '/skills'`,
			);
			await stack.sql(`DELETE FROM contact_links WHERE id = (SELECT min(id) FROM contact_links)`);
			const linkCount = await stack.sql('SELECT count(*) FROM contact_links');

			const container = await stack.startDirectus({ name: 'restart', withAdminPassword: false });
			expect(await stack.waitForHealth(container, STARTUP_TIMEOUT_MS)).toBe('healthy');

			const records = await stack.startupRecords(container);
			expect(
				records.find((record) => record.msg === 'Schema compared with the versioned snapshot'),
			).toMatchObject({
				changes: 0,
				destructive: 0,
			});
			expect(records.filter((record) => record.msg === 'Seed imported')).toEqual([]);
			expect(await stack.sql(`SELECT seo_title FROM pages WHERE route = '/skills'`)).toEqual([
				'Edited in the Studio',
			]);
			expect(await stack.sql('SELECT count(*) FROM contact_links')).toEqual(linkCount);

			await expectNoSecretInLogs(stack, container);
			await stack.stop(container);
			await stack.remove(container);
		},
		STARTUP_TIMEOUT_MS + 60_000,
	);
});

describe('two containers starting at once', () => {
	const stack = new Stack();

	beforeAll(async () => {
		await stack.start();
	}, 120_000);

	afterAll(async () => {
		await stack.dispose();
	}, 60_000);

	it(
		'configure and seed one after the other',
		async () => {
			const [first, second] = await Promise.all([
				stack.startDirectus({ name: 'a', withAdminPassword: true }),
				stack.startDirectus({ name: 'b', withAdminPassword: true }),
			]);
			const states = await Promise.all([
				stack.waitForHealth(first, STARTUP_TIMEOUT_MS),
				stack.waitForHealth(second, STARTUP_TIMEOUT_MS),
			]);
			expect(states).toEqual(['healthy', 'healthy']);

			const imports = await Promise.all(
				[first, second].map(
					async (container) =>
						(await stack.startupRecords(container)).filter(
							(record) => record.msg === 'Seed imported',
						).length,
				),
			);
			expect([...imports].sort()).toEqual([0, 9]);
			expect(await stack.sql('SELECT count(*) FROM pages')).toEqual(['6']);
			expect(
				await stack.sql("SELECT count(*) FROM directus_users WHERE email = 'admin@example.com'"),
			).toEqual(['1']);
			expect(await stack.sql('SELECT count(*) FROM jonathan_about.seed_markers')).toEqual(['11']);
		},
		2 * STARTUP_TIMEOUT_MS,
	);
});

describe('destructive schema changes', () => {
	const stack = new Stack();
	let syncDirectory: string;

	beforeAll(async () => {
		await stack.start();
		syncDirectory = await mkdtemp(join(tmpdir(), 'directus-sync-destructive-'));
		// The container runs as an unprivileged user, which must be able to read the mount.
		await chmod(syncDirectory, 0o755);
		await cp(join(packageRoot, 'sync'), syncDirectory, { recursive: true });
		const directory = schemaDirectory(syncDirectory);
		const file = (await readdir(directory)).find((name) => name.startsWith('pages_'));
		if (file === undefined) {
			throw new Error('No schema file for pages');
		}
		const path = join(directory, file);
		const content = JSON.parse(await readFile(path, 'utf8')) as { fields: { field: string }[] };
		content.fields = content.fields.filter((field) => field.field !== 'seo_description');
		await writeFile(path, JSON.stringify(content, null, 2));
	}, 120_000);

	afterAll(async () => {
		await stack.dispose();
		await rm(syncDirectory, { recursive: true, force: true });
	}, 60_000);

	it(
		'are refused by default, without changing the database',
		async () => {
			const first = await stack.startDirectus({ name: 'seed', withAdminPassword: true });
			expect(await stack.waitForHealth(first, STARTUP_TIMEOUT_MS)).toBe('healthy');
			await stack.stop(first);
			await stack.remove(first);

			const container = await stack.startDirectus({
				name: 'refused',
				withAdminPassword: false,
				syncDirectory,
			});
			expect(await stack.waitForHealth(container, STARTUP_TIMEOUT_MS)).toBe('exited');
			expect(await stack.exitCode(container)).not.toBe(0);

			const records = await stack.startupRecords(container);
			const refusal = records.find(
				(record) => record.msg === 'Startup refused: destructive schema changes',
			);
			expect(refusal?.changes).toEqual([
				{ kind: 'drop-field', collection: 'pages', field: 'seo_description', from: null, to: null },
			]);
			expect(
				await stack.sql(
					`SELECT count(*) FROM information_schema.columns WHERE table_name = 'pages' AND column_name = 'seo_description'`,
				),
			).toEqual(['1']);
		},
		2 * STARTUP_TIMEOUT_MS,
	);

	it(
		'are applied and logged when DIRECTUS_ALLOW_DESTRUCTIVE_SCHEMA is true',
		async () => {
			const container = await stack.startDirectus({
				name: 'allowed',
				withAdminPassword: false,
				syncDirectory,
				environment: { DIRECTUS_ALLOW_DESTRUCTIVE_SCHEMA: 'true' },
			});
			expect(await stack.waitForHealth(container, STARTUP_TIMEOUT_MS)).toBe('healthy');

			const records = await stack.startupRecords(container);
			expect(records.find((record) => record.msg === 'Destructive schema change')?.change).toEqual({
				kind: 'drop-field',
				collection: 'pages',
				field: 'seo_description',
				from: null,
				to: null,
			});
			expect(records.find((record) => record.msg === 'Schema change applied')?.change).toEqual({
				target: 'field',
				collection: 'pages',
				field: 'seo_description',
				kind: 'D',
				path: null,
			});
			expect(
				await stack.sql(
					`SELECT count(*) FROM information_schema.columns WHERE table_name = 'pages' AND column_name = 'seo_description'`,
				),
			).toEqual(['0']);
		},
		STARTUP_TIMEOUT_MS + 60_000,
	);
});
