import { describe, expect, it } from 'vitest';
import type { SchemaSnapshot } from '../../src/runtime/sync-files.ts';
import {
	createTranslator,
	interfaceName,
	renderContentTypes,
	translationText,
} from '../../src/tools/content-types.ts';

const english = (translation: string) => [{ language: 'en-US', translation }];

const snapshot: SchemaSnapshot = {
	version: 1,
	directus: '12.7.0',
	vendor: 'postgres',
	collections: [
		{ collection: 'content', meta: { singleton: false }, schema: null },
		{
			collection: 'site_settings',
			meta: { singleton: true, note: '$t:site_settings_note' },
			schema: { name: 'site_settings' },
		},
		{ collection: 'skill_groups', meta: { singleton: false }, schema: { name: 'skill_groups' } },
		{ collection: 'skills', meta: { singleton: false }, schema: { name: 'skills' } },
		{ collection: 'directus_users', meta: null, schema: { name: 'directus_users' } },
	],
	fields: [
		{
			collection: 'site_settings',
			field: 'id',
			type: 'integer',
			meta: {},
			schema: { is_nullable: false },
		},
		{
			collection: 'site_settings',
			field: 'group_seo',
			type: 'alias',
			meta: { special: ['alias', 'no-data', 'group'] },
			schema: null,
		},
		{
			collection: 'site_settings',
			field: 'site_name',
			type: 'string',
			meta: { translations: english('Site name'), note: 'Shown in titles.' },
			schema: { is_nullable: false },
		},
		{
			collection: 'site_settings',
			field: 'gtm_container_id',
			type: 'string',
			meta: {},
			schema: { is_nullable: true },
		},
		{
			collection: 'site_settings',
			field: 'theme',
			type: 'string',
			meta: {
				interface: 'select-dropdown',
				options: {
					choices: [
						{ text: 'Green', value: 'green' },
						{ text: 'Amber', value: 'amber' },
					],
				},
			},
			schema: { is_nullable: false },
		},
		{
			collection: 'site_settings',
			field: 'share_image',
			type: 'uuid',
			meta: { special: ['file'] },
			schema: { is_nullable: true },
		},
		{
			collection: 'site_settings',
			field: 'commands',
			type: 'json',
			meta: {
				interface: 'list',
				options: {
					fields: [
						{
							field: 'command',
							type: 'string',
							meta: {
								required: true,
								translations: english('Command'),
								options: { choices: [{ value: 'help' }, { value: 'ls' }] },
							},
						},
						{ field: 'note', type: 'string', meta: { required: false } },
					],
				},
			},
			schema: { is_nullable: false },
		},
		{
			collection: 'skill_groups',
			field: 'id',
			type: 'integer',
			meta: {},
			schema: { is_nullable: false },
		},
		{
			collection: 'skill_groups',
			field: 'skills',
			type: 'alias',
			meta: { special: ['o2m'] },
			schema: null,
		},
		{
			collection: 'skills',
			field: 'id',
			type: 'integer',
			meta: {},
			schema: { is_nullable: false },
		},
		{
			collection: 'skills',
			field: 'skill_group',
			type: 'integer',
			meta: {},
			schema: { is_nullable: false },
		},
	],
	systemFields: [],
	relations: [
		{
			collection: 'skills',
			field: 'skill_group',
			related_collection: 'skill_groups',
			meta: { one_field: 'skills' },
		},
		{
			collection: 'site_settings',
			field: 'share_image',
			related_collection: 'directus_files',
			meta: {},
		},
	],
};

const translate = createTranslator([
	{ key: 'site_settings_note', language: 'en-US', value: 'Settings of the whole site.' },
	{ key: 'site_settings_note', language: 'fr-FR', value: 'Réglages du site.' },
	{
		key: 'site_settings_placeholder_note',
		language: 'en-US',
		value: "Keep {'{'}count{'}'} in the text.",
	},
]);

describe('interfaceName', () => {
	it.each([
		['skill_groups', false, 'SkillGroup'],
		['legal_sections', false, 'LegalSection'],
		['contact-links', false, 'ContactLink'],
		['entries', false, 'Entry'],
		['address', false, 'Address'],
		['site_settings', true, 'SiteSettings'],
	])('names %s', (collection, singleton, expected) => {
		expect(interfaceName(collection, singleton)).toBe(expected);
	});
});

describe('createTranslator', () => {
	it('resolves translation keys in English and keeps plain text', () => {
		expect(translate('$t:site_settings_note')).toBe('Settings of the whole site.');
		expect(translate('$t:missing')).toBeUndefined();
		expect(translate('Plain')).toBe('Plain');
		expect(translate(null)).toBeUndefined();
	});

	it('shows the literal interpolations of vue-i18n as the Studio does', () => {
		expect(translate('$t:site_settings_placeholder_note')).toBe('Keep {count} in the text.');
		expect(translationText("{'@'} and {'|'}")).toBe('@ and |');
	});
});

describe('renderContentTypes', () => {
	const output = renderContentTypes({
		snapshot,
		translate,
		source: 'apps/directus/sync/directus/default/schema',
		command: 'pnpm types:generate',
	});

	it('writes a header naming the source and the command', () => {
		expect(output).toContain('apps/directus/sync/directus/default/schema');
		expect(output).toContain('pnpm types:generate');
	});

	it('maps scalar, nullable, choice, file and repeater fields', () => {
		expect(output).toContain('Settings of the whole site.');
		expect(output).toMatch(/Site name\. Shown in titles\.\s*\*\/\s*site_name: string;/);
		expect(output).toContain('gtm_container_id: string | null;');
		expect(output).toContain("theme: 'green' | 'amber';");
		expect(output).toContain('share_image: string | DirectusFile<ContentSchema> | null;');
		expect(output).toContain('commands: SiteSettingsCommandsItem[];');
		expect(output).toContain("command: 'help' | 'ls';");
		expect(output).toContain('note?: string | null;');
	});

	it('leaves out group fields, folders and system collections', () => {
		expect(output).not.toContain('group_seo');
		expect(output).not.toMatch(/interface Content\b/);
		expect(output).not.toMatch(/interface DirectusUser\b/);
	});

	it('maps both sides of a one-to-many relation', () => {
		expect(output).toContain('skill_group: number | SkillGroup;');
		expect(output).toContain('skills: (number | Skill)[];');
	});

	it('declares singletons as objects and other collections as lists in the schema', () => {
		expect(output).toContain('site_settings: SiteSettings;');
		expect(output).toContain('skill_groups: SkillGroup[];');
		expect(output).toContain('skills: Skill[];');
	});
});
