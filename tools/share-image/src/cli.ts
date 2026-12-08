/**
 * Renders `apps/directus/seed/share-image.png` from the profile of
 * `apps/directus/seed/content.json`.
 *
 *   node src/cli.ts           writes the image
 *   node src/cli.ts --check   renders in memory and fails when the committed image differs
 */

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { renderShareImage, type ShareImageContent } from './render.ts';

const SEED = new URL('../../../apps/directus/seed/', import.meta.url);
const IMAGE = new URL('share-image.png', SEED);
const SITE_HOST = 'www.jonathan-about.com';

interface SeedProfile {
	readonly full_name: string;
	readonly job_title: string;
	readonly expertise: readonly { readonly label: string }[];
}

function isProfile(value: unknown): value is SeedProfile {
	if (typeof value !== 'object' || value === null) {
		return false;
	}
	const profile = value as Record<string, unknown>;
	return (
		typeof profile.full_name === 'string' &&
		typeof profile.job_title === 'string' &&
		Array.isArray(profile.expertise) &&
		profile.expertise.every(
			(item: unknown) =>
				typeof item === 'object' &&
				item !== null &&
				typeof (item as Record<string, unknown>).label === 'string',
		)
	);
}

async function seedContent(): Promise<ShareImageContent> {
	const seed = JSON.parse(await readFile(new URL('content.json', SEED), 'utf8')) as {
		profile?: unknown;
	};
	if (!isProfile(seed.profile)) {
		throw new Error('content.json has no valid profile');
	}
	return {
		fullName: seed.profile.full_name,
		jobTitle: seed.profile.job_title,
		expertise: seed.profile.expertise.map((item) => item.label),
		host: SITE_HOST,
	};
}

const { values } = parseArgs({ options: { check: { type: 'boolean', default: false } } });
const image = await renderShareImage(await seedContent());
const path = fileURLToPath(IMAGE);

if (values.check) {
	const committed = await readFile(IMAGE);
	if (!committed.equals(image)) {
		process.stderr.write(`${path} differs from its rendering; run the render script.\n`);
		process.exitCode = 1;
	} else {
		process.stdout.write(`${path} matches its rendering.\n`);
	}
} else {
	await writeFile(IMAGE, image);
	process.stdout.write(`${path} written (${String(image.length)} bytes).\n`);
}
