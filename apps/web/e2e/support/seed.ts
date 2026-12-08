/**
 * The content seed of the Directus image (`apps/directus/seed/content.json`),
 * which a fresh stack serves. The browser tests check the pages against it.
 */

import { readFileSync } from 'node:fs';
import { REPOSITORY_ROOT } from './stack.ts';

type JsonObject = Readonly<Record<string, unknown>>;

function isObject(value: unknown): value is JsonObject {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function object(value: unknown, path: string): JsonObject {
	if (!isObject(value)) {
		throw new Error(`seed: ${path} is not an object`);
	}
	return value;
}

function list(value: unknown, path: string): readonly unknown[] {
	if (!Array.isArray(value)) {
		throw new Error(`seed: ${path} is not a list`);
	}
	return value;
}

function text(parent: JsonObject, key: string, path: string): string {
	const value = parent[key];
	if (typeof value !== 'string') {
		throw new Error(`seed: ${path}.${key} is not a string`);
	}
	return value;
}

function optionalText(parent: JsonObject, key: string, path: string): string | null {
	const value = parent[key];
	if (value === null || value === undefined) {
		return null;
	}
	return text(parent, key, path);
}

export interface SeedPage {
	readonly route: string;
	readonly command: string;
	readonly seoTitle: string;
	readonly showInMenu: boolean;
}

export interface SeedSkillGroup {
	readonly category: string;
	readonly matrixAlias: string;
	readonly skills: readonly string[];
}

export interface SeedProject {
	readonly slug: string;
	readonly title: string;
	readonly websiteUrl: string | null;
	readonly githubUrl: string | null;
}

export interface SeedEducation {
	readonly school: string;
	readonly degree: string;
	readonly fieldOfStudy: string;
	readonly startMonth: string;
}

export interface SeedContactLink {
	readonly label: string;
	readonly url: string;
}

export interface SeedLegalSection {
	readonly slug: string;
	readonly title: string;
}

export interface SeedContent {
	readonly fullName: string;
	readonly jobTitle: string;
	readonly expertise: readonly string[];
	readonly siteName: string;
	readonly xCreator: string;
	readonly labels: { readonly notFound: string; readonly previous: string; readonly legal: string };
	readonly pages: readonly SeedPage[];
	readonly skillGroups: readonly SeedSkillGroup[];
	readonly projects: readonly SeedProject[];
	readonly education: readonly SeedEducation[];
	readonly contactLinks: readonly SeedContactLink[];
	readonly legalSections: readonly SeedLegalSection[];
}

function readSeed(): SeedContent {
	const root = object(
		JSON.parse(readFileSync(`${REPOSITORY_ROOT}apps/directus/seed/content.json`, 'utf8')),
		'content',
	);
	const profile = object(root.profile, 'profile');
	const settings = object(root.site_settings, 'site_settings');
	const items = (key: string): JsonObject[] =>
		list(root[key], key).map((entry, index) => object(entry, `${key}[${index}]`));

	return {
		fullName: text(profile, 'full_name', 'profile'),
		jobTitle: text(profile, 'job_title', 'profile'),
		expertise: list(profile.expertise, 'profile.expertise').map((entry, index) =>
			text(object(entry, `expertise[${index}]`), 'label', `expertise[${index}]`),
		),
		siteName: text(settings, 'site_name', 'site_settings'),
		xCreator: text(settings, 'x_creator', 'site_settings'),
		labels: {
			notFound: text(settings, 'ui_not_found', 'site_settings'),
			previous: text(settings, 'ui_previous', 'site_settings'),
			legal: text(settings, 'ui_legal', 'site_settings'),
		},
		pages: items('pages').map((page) => ({
			route: text(page, 'route', 'pages'),
			command: text(page, 'command_label', 'pages'),
			seoTitle: text(page, 'seo_title', 'pages'),
			showInMenu: page.show_in_menu === true,
		})),
		skillGroups: items('skill_groups').map((group) => ({
			category: text(group, 'category', 'skill_groups'),
			matrixAlias: text(group, 'matrix_alias', 'skill_groups'),
			skills: list(group.skills, 'skill_groups.skills').map((skill, index) =>
				text(object(skill, `skills[${index}]`), 'name', `skills[${index}]`),
			),
		})),
		projects: items('projects').map((project) => ({
			slug: text(project, 'slug', 'projects'),
			title: text(project, 'title', 'projects'),
			websiteUrl: optionalText(project, 'website_url', 'projects'),
			githubUrl: optionalText(project, 'github_url', 'projects'),
		})),
		education: items('education').map((entry) => ({
			school: text(entry, 'school', 'education'),
			degree: text(entry, 'degree', 'education'),
			fieldOfStudy: text(entry, 'field_of_study', 'education'),
			startMonth: text(entry, 'start_month', 'education'),
		})),
		contactLinks: items('contact_links').map((link) => ({
			label: text(link, 'label', 'contact_links'),
			url: text(link, 'url', 'contact_links'),
		})),
		legalSections: items('legal_sections').map((section) => ({
			slug: text(section, 'slug', 'legal_sections'),
			title: text(section, 'title', 'legal_sections'),
		})),
	};
}

export const SEED: SeedContent = readSeed();
