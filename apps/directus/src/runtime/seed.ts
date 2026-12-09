/**
 * Imports the content seed and maintains the service users.
 *
 * Content: each unit (a collection, or skill groups with their skills) is
 * imported at most once. A marker row in `jonathan_about.seed_markers`
 * records it, so content deleted in the Studio never comes back and content
 * edited in the Studio is never overwritten. A unit whose table already holds
 * rows is marked without being imported. Each unit is created in a single
 * request, which Directus runs in one transaction, so a unit is either fully
 * imported or not at all.
 *
 * Users, on every startup:
 * - `site-reader` is created or updated with the token of `SITE_READER_TOKEN`
 *   and the `Site reader` role;
 * - the administrator account of `ADMIN_EMAIL`, once it exists, gets the
 *   French Studio interface, once. The account is looked up through the
 *   database connection, so the address never appears in a request URL.
 */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
	createItems,
	createUser,
	readFiles,
	readRoles,
	readUsers,
	updateSingleton,
	updateUser,
	uploadFiles,
} from '@directus/sdk';
import type {
	ContactLink,
	ContentSchema,
	Education,
	IntroSettings,
	LegalSection,
	Page,
	Profile,
	Project,
	SiteSettings,
	Skill,
	SkillGroup,
} from '@jonathan-about/shared';
import type { AdminClient } from './configure.ts';
import {
	type DatabaseClient,
	findUserIdByEmail,
	hasSeedMarker,
	tableHasRows,
	writeSeedMarker,
} from './database.ts';
import type { RuntimeEnvironment } from './environment.ts';
import { InvalidSyncFilesError, StartupError } from './errors.ts';
import type { Logger } from './log.ts';

type New<T> = Omit<T, 'id'>;

export interface SeedSkillGroup extends Omit<New<SkillGroup>, 'skills'> {
	skills: Omit<New<Skill>, 'skill_group'>[];
}

/** Content of `seed/content.json`, one key per collection. */
export interface SeedContent {
	profile: New<Profile>;
	site_settings: Omit<New<SiteSettings>, 'default_share_image'>;
	intro_settings: New<IntroSettings>;
	pages: Omit<New<Page>, 'share_image'>[];
	skill_groups: SeedSkillGroup[];
	projects: New<Project>[];
	education: New<Education>[];
	contact_links: New<ContactLink>[];
	legal_sections: New<LegalSection>[];
}

export const SEED_KEYS = [
	'profile',
	'site_settings',
	'intro_settings',
	'pages',
	'skill_groups',
	'projects',
	'education',
	'contact_links',
	'legal_sections',
] as const satisfies readonly (keyof SeedContent)[];

export const SITE_READER = {
	userId: 'a6ce3970-d64b-4d54-b0b8-4e28faacd92c',
	roleName: 'Site reader',
} as const;

/** The default share image is uploaded with a fixed id, so that a retried import finds it. */
export const SHARE_IMAGE = {
	id: '6e35911c-26ca-4c2b-ad06-8437f380cf10',
	file: 'share-image.png',
	title: 'Default share image',
	mimeType: 'image/png',
} as const;

const ADMIN_LANGUAGE_MARKER = 'admin_language';
const ADMIN_LANGUAGE = 'fr-FR';

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Reads `content.json` and checks that every collection is present with the right shape. */
export async function readSeedContent(seedRoot: string): Promise<SeedContent> {
	const path = join(seedRoot, 'content.json');
	let parsed: unknown;
	try {
		parsed = JSON.parse(await readFile(path, 'utf8')) as unknown;
	} catch (error) {
		throw new InvalidSyncFilesError(`Cannot read the content seed ${path}`, { cause: error });
	}
	if (!isRecord(parsed)) {
		throw new InvalidSyncFilesError(`${path} must be an object`);
	}
	const singletons = new Set<string>(['profile', 'site_settings', 'intro_settings']);
	for (const key of SEED_KEYS) {
		const value = parsed[key];
		const valid = singletons.has(key)
			? isRecord(value)
			: Array.isArray(value) && value.every(isRecord);
		if (!valid) {
			throw new InvalidSyncFilesError(
				`${path}: ${key} must be ${singletons.has(key) ? 'an object' : 'a list of objects'}`,
			);
		}
	}
	return parsed as unknown as SeedContent;
}

interface SeedUnit {
	/** Markers written once the unit is imported; also the tables checked for existing rows. */
	readonly collections: readonly (keyof ContentSchema)[];
	readonly apply: () => Promise<unknown>;
}

export interface SeedOptions {
	readonly client: AdminClient;
	readonly database: DatabaseClient;
	readonly environment: RuntimeEnvironment;
	readonly seedRoot: string;
	readonly logger: Logger;
}

async function ensureShareImage(
	client: AdminClient,
	seedRoot: string,
	logger: Logger,
): Promise<string> {
	const existing = await client.request(
		readFiles({ filter: { id: { _eq: SHARE_IMAGE.id } }, fields: ['id'], limit: 1 }),
	);
	if (existing.length > 0) {
		return SHARE_IMAGE.id;
	}
	const bytes = await readFile(join(seedRoot, SHARE_IMAGE.file));
	const form = new FormData();
	form.append('id', SHARE_IMAGE.id);
	form.append('title', SHARE_IMAGE.title);
	form.append('file', new Blob([bytes], { type: SHARE_IMAGE.mimeType }), SHARE_IMAGE.file);
	await client.request(uploadFiles(form));
	logger.info('Default share image uploaded', { file: SHARE_IMAGE.id });
	return SHARE_IMAGE.id;
}

function seedUnits(options: SeedOptions, content: SeedContent): SeedUnit[] {
	const { client, seedRoot, logger } = options;
	return [
		{
			collections: ['profile'],
			apply: () => client.request(updateSingleton('profile', content.profile)),
		},
		{
			collections: ['site_settings'],
			apply: async () => {
				const shareImage = await ensureShareImage(client, seedRoot, logger);
				return client.request(
					updateSingleton('site_settings', {
						...content.site_settings,
						default_share_image: shareImage,
					}),
				);
			},
		},
		{
			collections: ['intro_settings'],
			apply: () => client.request(updateSingleton('intro_settings', content.intro_settings)),
		},
		{ collections: ['pages'], apply: () => client.request(createItems('pages', content.pages)) },
		{
			collections: ['skill_groups', 'skills'],
			apply: () => client.request(createItems('skill_groups', content.skill_groups)),
		},
		{
			collections: ['projects'],
			apply: () => client.request(createItems('projects', content.projects)),
		},
		{
			collections: ['education'],
			apply: () => client.request(createItems('education', content.education)),
		},
		{
			collections: ['contact_links'],
			apply: () => client.request(createItems('contact_links', content.contact_links)),
		},
		{
			collections: ['legal_sections'],
			apply: () => client.request(createItems('legal_sections', content.legal_sections)),
		},
	];
}

async function importContent(options: SeedOptions): Promise<void> {
	const { database, logger } = options;
	const content = await readSeedContent(options.seedRoot);
	for (const unit of seedUnits(options, content)) {
		const unitLogger = logger.child({ collections: unit.collections });
		const markers = await Promise.all(
			unit.collections.map((collection) => hasSeedMarker(database, collection)),
		);
		if (markers.some(Boolean)) {
			for (const collection of unit.collections) {
				await writeSeedMarker(database, collection);
			}
			unitLogger.debug('Seed already imported');
			continue;
		}
		const populated = await Promise.all(
			unit.collections.map((collection) => tableHasRows(database, collection)),
		);
		if (populated.some(Boolean)) {
			unitLogger.info('Existing content kept; seed marked as imported');
		} else {
			await unit.apply();
			unitLogger.info('Seed imported');
		}
		for (const collection of unit.collections) {
			await writeSeedMarker(database, collection);
		}
	}
}

async function upsertSiteReader(options: SeedOptions): Promise<void> {
	const { client, environment, logger } = options;
	const roles = await client.request(
		readRoles({ filter: { name: { _eq: SITE_READER.roleName } }, fields: ['id'], limit: 1 }),
	);
	const role = roles[0]?.id;
	if (role === undefined) {
		throw new StartupError(`The ${SITE_READER.roleName} role is missing from the configuration`);
	}
	const user = {
		first_name: 'Site',
		last_name: 'reader',
		description: 'Read-only service account of the website, authenticated by a static token.',
		status: 'active',
		role,
		token: environment.siteReaderToken,
	} as const;
	const existing = await client.request(
		readUsers({ filter: { id: { _eq: SITE_READER.userId } }, fields: ['id'], limit: 1 }),
	);
	if (existing.length > 0) {
		await client.request(updateUser(SITE_READER.userId, user));
		logger.info('site-reader updated');
	} else {
		await client.request(createUser({ id: SITE_READER.userId, ...user }));
		logger.info('site-reader created');
	}
}

async function setAdminLanguage(options: SeedOptions): Promise<void> {
	const { client, database, environment, logger } = options;
	if (environment.adminEmail === null || (await hasSeedMarker(database, ADMIN_LANGUAGE_MARKER))) {
		return;
	}
	const admin = await findUserIdByEmail(database, environment.adminEmail);
	if (admin === null) {
		logger.info('No administrator account for ADMIN_EMAIL yet; Studio language left unchanged');
		return;
	}
	await client.request(updateUser(admin, { language: ADMIN_LANGUAGE }));
	await writeSeedMarker(database, ADMIN_LANGUAGE_MARKER);
	logger.info('Administrator Studio language set', { language: ADMIN_LANGUAGE });
}

export async function seed(options: SeedOptions): Promise<void> {
	await importContent(options);
	await upsertSiteReader(options);
	await setAdminLanguage(options);
}
