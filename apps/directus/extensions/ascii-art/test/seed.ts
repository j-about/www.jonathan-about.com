/** ASCII logo of the content seed, the reference drawing of the tests. */
import content from '../../../seed/content.json' with { type: 'json' };

/** SHA-256 of the seeded logo, also checked by the Directus seed tests. */
export const SEEDED_LOGO_SHA256 =
	'41e1c1e12a1f3837f25679a8e1c391bd6e9652eb513968728ca9d4f7b5b555dd';

function findSeededLogo(): string {
	const project = content.projects.find((candidate) => candidate.slug === 'suretbon');
	if (project === undefined || typeof project.ascii_logo !== 'string') {
		throw new Error('The content seed has no ASCII logo for the suretbon project.');
	}
	return project.ascii_logo;
}

export const seededLogo = findSeededLogo();

/** Hexadecimal SHA-256 of the UTF-8 bytes of `text`. */
export async function sha256Hex(text: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
	return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
