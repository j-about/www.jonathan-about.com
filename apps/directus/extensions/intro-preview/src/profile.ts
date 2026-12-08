/**
 * Profile name of the default title, read from the `profile` singleton with
 * the Studio's API client, as the signed-in user.
 */

/** The part of the Studio's API client (`useApi()`) the reading uses. */
export interface ProfileApi {
	get(
		url: string,
		config: { readonly params: Readonly<Record<string, unknown>> },
	): Promise<{
		readonly data: unknown;
	}>;
}

/** Error raised when the profile name cannot be read. */
export class ProfileNameError extends Error {
	override readonly name = 'ProfileNameError';
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Reads `profile.full_name`. */
export async function readProfileName(api: ProfileApi): Promise<string> {
	let body: unknown;
	try {
		({ data: body } = await api.get('/items/profile', { params: { fields: ['full_name'] } }));
	} catch (cause) {
		throw new ProfileNameError('The profile could not be read.', { cause });
	}
	const item = isRecord(body) ? body.data : undefined;
	const name = isRecord(item) ? item.full_name : undefined;
	if (typeof name !== 'string' || name.trim() === '') {
		throw new ProfileNameError('The profile has no full name.');
	}
	return name.trim();
}

/** Default title of the intro: the profile name in capitals. */
export function defaultTitle(fullName: string): string {
	return fullName.toUpperCase();
}
