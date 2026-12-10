import { describe, expect, it } from 'vitest';
import { InvalidSyncFilesError } from '../../src/runtime/errors.ts';
import {
	byCodeUnit,
	type DataCollection,
	restoreCommittedIdentities,
	type SyncRecord,
} from '../../src/runtime/sync-identity.ts';

function data(collection: string, records: SyncRecord[]): DataCollection {
	return { collection, primaryKey: 'id', records };
}

function records(
	collections: readonly DataCollection[],
	collection: string,
): readonly SyncRecord[] {
	const found = collections.find((entry) => entry.collection === collection);
	if (found === undefined) {
		throw new Error(`No ${collection}`);
	}
	return found.records;
}

const committed: DataCollection[] = [
	data('directus_roles', [
		{ id: 'role-admin', name: 'Administrator', parent: null },
		{ id: 'role-reader', name: 'Site reader', parent: null },
	]),
	data('directus_policies', [
		{ id: 'policy-admin', name: 'Administrator' },
		{ id: 'policy-public', name: '$t:public_label' },
		{ id: 'policy-reader', name: 'Site reader' },
	]),
	data('directus_access', [
		{ id: 'access-admin', policy: 'policy-admin', role: 'role-admin', user: null },
		{ id: 'access-public', policy: 'policy-public', role: null, user: null },
		{ id: 'access-reader', policy: 'policy-reader', role: 'role-reader', user: null },
	]),
	data('directus_permissions', [
		{ id: 1, action: 'read', collection: 'profile', policy: 'policy-reader' },
		{ id: 10, action: 'read', collection: 'legal_sections', policy: 'policy-reader' },
		{ id: 2, action: 'read', collection: 'pages', policy: 'policy-reader' },
	]),
	data('directus_settings', [{ id: 1, public_registration_role: 'role-reader' }]),
];

describe('restoreCommittedIdentities', () => {
	it('gives the records created at installation and the database-assigned keys their committed keys', () => {
		const pulled: DataCollection[] = [
			data('directus_roles', [
				{ id: 'db-role-admin', name: 'Administrator', parent: null },
				{ id: 'role-reader', name: 'Site reader', parent: null },
			]),
			data('directus_policies', [
				{ id: 'db-policy-admin', name: 'Administrator' },
				{ id: 'policy-public', name: '$t:public_label' },
				{ id: 'policy-reader', name: 'Site reader' },
			]),
			data('directus_access', [
				{ id: 'db-access-admin', policy: 'db-policy-admin', role: 'db-role-admin', user: null },
				{ id: 'db-access-public', policy: 'policy-public', role: null, user: null },
				{ id: 'access-reader', policy: 'policy-reader', role: 'role-reader', user: null },
			]),
			data('directus_permissions', [
				{ id: 1, action: 'read', collection: 'profile', policy: 'policy-reader' },
				{ id: 2, action: 'read', collection: 'legal_sections', policy: 'policy-reader' },
				{ id: 3, action: 'read', collection: 'pages', policy: 'policy-reader' },
			]),
			data('directus_settings', [{ id: 1, public_registration_role: 'role-reader' }]),
		];
		expect(restoreCommittedIdentities(pulled, committed)).toEqual(committed);
	});

	it('rewrites the references to a re-keyed record and sorts the records by key', () => {
		const pulled: DataCollection[] = [
			data('directus_roles', [
				{ id: 'a-role', name: 'Site reader', parent: null },
				{ id: 'b-role', name: 'Administrator', parent: null },
			]),
			data('directus_policies', [{ id: 'z-policy', name: 'Site reader' }]),
			data('directus_permissions', [
				{ id: 7, action: 'read', collection: 'pages', policy: 'z-policy' },
			]),
			data('directus_settings', [{ id: 1, public_registration_role: 'a-role' }]),
		];
		const restored = restoreCommittedIdentities(pulled, committed);
		expect(records(restored, 'directus_roles').map((record) => record.id)).toEqual([
			'role-admin',
			'role-reader',
		]);
		expect(records(restored, 'directus_permissions')).toEqual([
			{ id: 2, action: 'read', collection: 'pages', policy: 'policy-reader' },
		]);
		expect(records(restored, 'directus_settings')).toEqual([
			{ id: 1, public_registration_role: 'role-reader' },
		]);
	});

	it('keeps the key of a record the Studio added, and renumbers it when a restored key took it', () => {
		const pulled: DataCollection[] = [
			data('directus_policies', [{ id: 'policy-reader', name: 'Site reader' }]),
			data('directus_permissions', [
				{ id: 1, action: 'read', collection: 'profile', policy: 'policy-reader' },
				{ id: 10, action: 'read', collection: 'pages', policy: 'policy-reader' },
				{ id: 11, action: 'read', collection: 'skills', policy: 'policy-reader' },
				{ id: 2, action: 'read', collection: 'education', policy: 'policy-reader' },
			]),
		];
		expect(records(restoreCommittedIdentities(pulled, committed), 'directus_permissions')).toEqual([
			{ id: 1, action: 'read', collection: 'profile', policy: 'policy-reader' },
			{ id: 11, action: 'read', collection: 'skills', policy: 'policy-reader' },
			{ id: 12, action: 'read', collection: 'education', policy: 'policy-reader' },
			{ id: 2, action: 'read', collection: 'pages', policy: 'policy-reader' },
		]);
	});

	it('keeps a renamed record created from the files under its key', () => {
		const pulled: DataCollection[] = [
			data('directus_roles', [
				{ id: 'role-reader', name: 'Website reader', parent: null },
				{ id: 'db-role-admin', name: 'Administrator', parent: null },
			]),
		];
		expect(
			records(restoreCommittedIdentities(pulled, committed), 'directus_roles').map((record) => [
				record.id,
				record.name,
			]),
		).toEqual([
			['role-admin', 'Administrator'],
			['role-reader', 'Website reader'],
		]);
	});

	it('leaves a record whose identifying fields match several committed records under its own key', () => {
		const twins = [
			data('directus_translations', [
				{ id: 't-1', key: 'label', language: 'fr-FR', value: 'Un' },
				{ id: 't-2', key: 'label', language: 'fr-FR', value: 'Deux' },
			]),
		];
		const pulled = [
			data('directus_translations', [{ id: 'db-t', key: 'label', language: 'fr-FR', value: 'Un' }]),
		];
		expect(records(restoreCommittedIdentities(pulled, twins), 'directus_translations')).toEqual([
			{ id: 'db-t', key: 'label', language: 'fr-FR', value: 'Un' },
		]);
	});

	it('rejects a record without a key', () => {
		const pulled = [data('directus_roles', [{ name: 'Administrator' }])];
		expect(() => restoreCommittedIdentities(pulled, committed)).toThrow(InvalidSyncFilesError);
	});
});

describe('byCodeUnit', () => {
	it('orders keys the way d6s writes them', () => {
		expect(['2', '10', '1', '11'].sort(byCodeUnit)).toEqual(['1', '10', '11', '2']);
	});
});
