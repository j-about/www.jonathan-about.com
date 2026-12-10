/**
 * Identity of the versioned configuration records across databases.
 *
 * `d6s sync pull` writes every record with the primary key it has in the
 * database it reads. A record that a push creates keeps the key of the files,
 * but two kinds of records get a key of their own in each database:
 * - the records Directus creates at installation, which a push matches by
 *   their identifying fields instead of creating them: the Administrator role
 *   and policy and the access rows of the Administrator role and the Public
 *   policy;
 * - the records whose integer key the database assigns (permissions, presets).
 *   A push sends them under temporary keys, in the order of the files.
 *
 * `restoreCommittedIdentities` gives each pulled record that stands for a
 * committed record the committed key, then rewrites the references to it, so
 * that a pull from any database of the same configuration writes the same
 * files. A pulled record stands for a committed record when both have the same
 * key, for keys the database does not assign, or else when both have the same
 * identifying fields, the fields a push matches records by (Environment Sync,
 * "Record identity"), references compared through the keys already restored.
 * Records are then sorted by key, as `d6s` writes them.
 */

import { InvalidSyncFilesError } from './errors.ts';

/** One record of a data file. */
export type SyncRecord = Readonly<Record<string, unknown>>;

/** The content of one data file of the versioned configuration. */
export interface DataCollection {
	readonly collection: string;
	readonly primaryKey: string;
	readonly records: readonly SyncRecord[];
}

type PrimaryKey = string | number;

interface IdentityRule {
	readonly collection: string;
	/** Fields a push matches a record by, as `d6s` defines them. */
	readonly identifyingFields: readonly string[];
	/** Whether the database assigns the key, so that equal keys say nothing about identity. */
	readonly keyAssignedByDatabase: boolean;
}

/** Identity rules, each collection after the collections its identifying fields reference. */
const IDENTITY_RULES: readonly IdentityRule[] = [
	{ collection: 'directus_roles', identifyingFields: ['name'], keyAssignedByDatabase: false },
	{ collection: 'directus_policies', identifyingFields: ['name'], keyAssignedByDatabase: false },
	{
		collection: 'directus_access',
		identifyingFields: ['role', 'user', 'policy'],
		keyAssignedByDatabase: false,
	},
	{
		collection: 'directus_permissions',
		identifyingFields: ['policy', 'collection', 'action'],
		keyAssignedByDatabase: true,
	},
	{
		collection: 'directus_flows',
		identifyingFields: ['name', 'folder'],
		keyAssignedByDatabase: false,
	},
	{
		collection: 'directus_operations',
		identifyingFields: ['flow', 'key'],
		keyAssignedByDatabase: false,
	},
	{
		collection: 'directus_presets',
		identifyingFields: ['collection', 'bookmark', 'role', 'user'],
		keyAssignedByDatabase: true,
	},
	{
		collection: 'directus_translations',
		identifyingFields: ['language', 'key'],
		keyAssignedByDatabase: false,
	},
];

/** Fields that hold the key of another record, by collection: field name to referenced collection. */
const REFERENCES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
	directus_roles: { parent: 'directus_roles' },
	directus_access: {
		role: 'directus_roles',
		user: 'directus_users',
		policy: 'directus_policies',
	},
	directus_permissions: { policy: 'directus_policies' },
	directus_flows: { operation: 'directus_operations', folder: 'directus_folders' },
	directus_operations: {
		flow: 'directus_flows',
		resolve: 'directus_operations',
		reject: 'directus_operations',
	},
	directus_presets: { role: 'directus_roles', user: 'directus_users' },
	directus_settings: { public_registration_role: 'directus_roles' },
};

/** Pulled key (as a string) to restored key, by collection. */
type KeyMaps = Map<string, ReadonlyMap<string, PrimaryKey>>;

function isPrimaryKey(value: unknown): value is PrimaryKey {
	return typeof value === 'string' || typeof value === 'number';
}

/** Orders strings by UTF-16 code unit, the order `d6s` sorts keys and records in. */
export function byCodeUnit(a: string, b: string): number {
	if (a < b) {
		return -1;
	}
	return a > b ? 1 : 0;
}

function keyOf(record: SyncRecord, primaryKey: string, collection: string): PrimaryKey {
	const key = record[primaryKey];
	if (!isPrimaryKey(key)) {
		throw new InvalidSyncFilesError(`A ${collection} record has no ${primaryKey} key`);
	}
	return key;
}

function translateReference(maps: KeyMaps, collection: string, value: unknown): unknown {
	if (!isPrimaryKey(value)) {
		return value;
	}
	return maps.get(collection)?.get(String(value)) ?? value;
}

function identityOf(
	record: SyncRecord,
	rule: IdentityRule,
	translate: (field: string, value: unknown) => unknown,
): string {
	return JSON.stringify(
		rule.identifyingFields.map((field) => translate(field, record[field] ?? null) ?? null),
	);
}

/** Smallest integer above every key in use. */
function nextIntegerKey(used: ReadonlySet<PrimaryKey>): number {
	let highest = 0;
	for (const key of used) {
		if (typeof key === 'number' && key > highest) {
			highest = key;
		}
	}
	return highest + 1;
}

/**
 * Restored key of each pulled record of one collection. A pulled record that
 * stands for no committed record keeps its key, unless a restored key took it;
 * it then gets the next free integer key.
 */
function restoreKeys(
	rule: IdentityRule,
	pulled: DataCollection,
	committed: DataCollection,
	maps: KeyMaps,
): Map<string, PrimaryKey> {
	const references = REFERENCES[rule.collection] ?? {};
	const pulledIdentity = (field: string, value: unknown): unknown => {
		const referenced = references[field];
		return referenced === undefined ? value : translateReference(maps, referenced, value);
	};
	const sameValue = (_field: string, value: unknown): unknown => value;

	const restored = new Map<string, PrimaryKey>();
	const claimed = new Set<string>();
	const committedKeys = committed.records.map((record) =>
		keyOf(record, committed.primaryKey, rule.collection),
	);
	const pulledKeys = pulled.records.map((record) =>
		keyOf(record, pulled.primaryKey, rule.collection),
	);

	if (!rule.keyAssignedByDatabase) {
		const committedKeySet = new Set(committedKeys.map(String));
		for (const key of pulledKeys) {
			if (committedKeySet.has(String(key))) {
				restored.set(String(key), key);
				claimed.add(String(key));
			}
		}
	}

	const candidates = new Map<string, PrimaryKey[]>();
	committed.records.forEach((record, index) => {
		const key = committedKeys[index];
		if (key === undefined || claimed.has(String(key))) {
			return;
		}
		const identity = identityOf(record, rule, sameValue);
		candidates.set(identity, [...(candidates.get(identity) ?? []), key]);
	});
	pulled.records.forEach((record, index) => {
		const key = pulledKeys[index];
		if (key === undefined || restored.has(String(key))) {
			return;
		}
		const matches = candidates.get(identityOf(record, rule, pulledIdentity)) ?? [];
		const [match] = matches;
		if (matches.length === 1 && match !== undefined && !claimed.has(String(match))) {
			restored.set(String(key), match);
			claimed.add(String(match));
		}
	});

	const unmatched = pulledKeys.filter((key) => !restored.has(String(key)));
	const taken = unmatched.filter((key) => claimed.has(String(key)));
	for (const key of unmatched) {
		if (!claimed.has(String(key))) {
			restored.set(String(key), key);
		}
	}
	const used = new Set<PrimaryKey>(restored.values());
	for (const key of taken.sort((a, b) => byCodeUnit(String(a), String(b)))) {
		if (typeof key !== 'number') {
			throw new InvalidSyncFilesError(`Two ${rule.collection} records would share the key ${key}`);
		}
		const renumbered = nextIntegerKey(used);
		restored.set(String(key), renumbered);
		used.add(renumbered);
	}
	return restored;
}

function rewriteRecord(
	record: SyncRecord,
	collection: string,
	primaryKey: string,
	maps: KeyMaps,
): SyncRecord {
	const references = REFERENCES[collection] ?? {};
	return Object.fromEntries(
		Object.entries(record).map(([field, value]) => {
			if (field === primaryKey) {
				return [field, translateReference(maps, collection, value)];
			}
			const referenced = references[field];
			return [
				field,
				referenced === undefined ? value : translateReference(maps, referenced, value),
			];
		}),
	);
}

/**
 * Gives the pulled records the keys of the committed records they stand for,
 * rewrites the references to them and sorts each collection's records by key.
 * Collections absent from the committed files are only sorted.
 */
export function restoreCommittedIdentities(
	pulled: readonly DataCollection[],
	committed: readonly DataCollection[],
): DataCollection[] {
	const pulledByName = new Map(pulled.map((data) => [data.collection, data]));
	const committedByName = new Map(committed.map((data) => [data.collection, data]));
	const maps: KeyMaps = new Map();
	for (const rule of IDENTITY_RULES) {
		const pulledData = pulledByName.get(rule.collection);
		const committedData = committedByName.get(rule.collection);
		if (pulledData !== undefined && committedData !== undefined) {
			maps.set(rule.collection, restoreKeys(rule, pulledData, committedData, maps));
		}
	}
	return pulled.map((data) => {
		const records = data.records
			.map((record) => rewriteRecord(record, data.collection, data.primaryKey, maps))
			.sort((a, b) =>
				byCodeUnit(
					String(keyOf(a, data.primaryKey, data.collection)),
					String(keyOf(b, data.primaryKey, data.collection)),
				),
			);
		return { ...data, records };
	});
}
