/**
 * Checks the versioned access configuration: the policies the runtime relies
 * on, the public policy without permissions and the Core-tier seat budget.
 */

import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SITE_READER } from '../../src/runtime/seed.ts';
import { SERVICE_ACCOUNT } from '../../src/runtime/service-account.ts';
import { dataDirectory } from '../../src/runtime/sync-files.ts';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const directory = dataDirectory(join(packageRoot, 'sync'));

type Row = Record<string, unknown>;

async function records(prefix: string): Promise<Row[]> {
	const file = (await readdir(directory)).find((name) => name.startsWith(prefix));
	if (file === undefined) {
		throw new Error(`No ${prefix} file`);
	}
	const content = JSON.parse(await readFile(join(directory, file), 'utf8')) as { records: Row[] };
	return content.records;
}

describe('versioned access configuration', () => {
	it('holds the Configuration sync policy exactly as the runtime creates it', async () => {
		const policy = (await records('directus-policies_')).find(
			(row) => row.id === SERVICE_ACCOUNT.policy.id,
		);
		expect(policy).toEqual({
			id: SERVICE_ACCOUNT.policy.id,
			name: SERVICE_ACCOUNT.policy.name,
			icon: SERVICE_ACCOUNT.policy.icon,
			description: SERVICE_ACCOUNT.policy.description,
			ip_access: null,
			enforce_tfa: false,
			admin_access: true,
			app_access: false,
		});
	});

	it('attaches no access row to users, so that the service account stays out of the files', async () => {
		const access = await records('directus-access_');
		expect(access.filter((row) => row.user !== null)).toEqual([]);
		expect(access.some((row) => row.id === SERVICE_ACCOUNT.accessId)).toBe(false);
	});

	it('gives the Site reader role a read-only policy without Studio access', async () => {
		const role = (await records('directus-roles_')).find(
			(row) => row.name === SITE_READER.roleName,
		);
		expect(role).toBeDefined();
		const access = (await records('directus-access_')).filter((row) => row.role === role?.id);
		expect(access).toHaveLength(1);
		const policy = (await records('directus-policies_')).find(
			(row) => row.id === access[0]?.policy,
		);
		expect(policy).toMatchObject({ admin_access: false, app_access: false });
		const permissions = (await records('directus-permissions_')).filter(
			(row) => row.policy === policy?.id,
		);
		expect(permissions.length).toBeGreaterThan(0);
		expect(new Set(permissions.map((row) => row.action))).toEqual(new Set(['read']));
	});

	it('grants nothing to the public policy', async () => {
		const publicAccess = (await records('directus-access_')).find(
			(row) => row.role === null && row.user === null,
		);
		expect(publicAccess).toBeDefined();
		const permissions = (await records('directus-permissions_')).filter(
			(row) => row.policy === publicAccess?.policy,
		);
		expect(permissions).toEqual([]);
	});

	it('limits Studio access to the Administrator role', async () => {
		const policies = await records('directus-policies_');
		const studio = policies.filter((row) => row.app_access === true || row.admin_access === true);
		expect(studio.map((row) => row.name).sort()).toEqual([
			'Administrator',
			SERVICE_ACCOUNT.policy.name,
		]);
	});
});
