/**
 * Requests to the Directus API of the stack, as the administrator.
 */

import { type APIRequestContext, expect } from '@playwright/test';
import { stackEnvironment } from './stack.ts';

function dataOf(body: unknown): Readonly<Record<string, unknown>> {
	if (typeof body !== 'object' || body === null || !('data' in body)) {
		throw new Error('Directus answered without data');
	}
	const { data } = body;
	if (typeof data !== 'object' || data === null || Array.isArray(data)) {
		throw new Error('Directus answered with unexpected data');
	}
	return Object.fromEntries(Object.entries(data));
}

/** Logs in as the administrator; resolves with the `Authorization` header of the session. */
export async function adminAuthorization(
	request: APIRequestContext,
): Promise<Record<string, string>> {
	const { directusUrl, adminEmail, adminPassword } = stackEnvironment();
	const response = await request.post(`${directusUrl}/auth/login`, {
		data: { email: adminEmail, password: adminPassword },
	});
	expect(response.status(), 'administrator login').toBe(200);
	const token = dataOf(await response.json()).access_token;
	if (typeof token !== 'string') {
		throw new Error('Directus login answered without an access token');
	}
	return { Authorization: `Bearer ${token}` };
}

/** Reads one text field of the `profile` singleton. */
export async function readProfileField(
	request: APIRequestContext,
	authorization: Record<string, string>,
	field: string,
): Promise<string> {
	const response = await request.get(
		`${stackEnvironment().directusUrl}/items/profile?fields=${field}`,
		{ headers: authorization },
	);
	expect(response.status()).toBe(200);
	const value = dataOf(await response.json())[field];
	if (typeof value !== 'string') {
		throw new Error(`profile.${field} is not a string`);
	}
	return value;
}

/** Nullable text fields of the `site_settings` singleton, as Directus stores them. */
export type SiteSettingsPatch = Readonly<Record<string, string | null>>;

/** Reads nullable text fields of the `site_settings` singleton. */
export async function readSiteSettings(
	request: APIRequestContext,
	authorization: Record<string, string>,
	fields: readonly string[],
): Promise<SiteSettingsPatch> {
	const response = await request.get(
		`${stackEnvironment().directusUrl}/items/site_settings?fields=${fields.join(',')}`,
		{ headers: authorization },
	);
	expect(response.status()).toBe(200);
	const data = dataOf(await response.json());
	return Object.fromEntries(
		fields.map((field) => {
			const value = data[field];
			if (value !== null && typeof value !== 'string') {
				throw new Error(`site_settings.${field} is not a nullable string`);
			}
			return [field, value];
		}),
	);
}

/**
 * Asks Directus to update fields of the `site_settings` singleton; resolves
 * with the HTTP status of its answer (400 when a value fails its validation).
 */
export async function requestSiteSettingsUpdate(
	request: APIRequestContext,
	authorization: Record<string, string>,
	patch: SiteSettingsPatch,
): Promise<number> {
	const response = await request.patch(`${stackEnvironment().directusUrl}/items/site_settings`, {
		headers: authorization,
		data: patch,
	});
	return response.status();
}

/** Updates fields of the `site_settings` singleton, which triggers the cache invalidation flow. */
export async function updateSiteSettings(
	request: APIRequestContext,
	authorization: Record<string, string>,
	patch: SiteSettingsPatch,
): Promise<void> {
	expect(await requestSiteSettingsUpdate(request, authorization, patch)).toBe(200);
}

/** Updates one text field of the `profile` singleton, which triggers the cache invalidation flow. */
export async function updateProfileField(
	request: APIRequestContext,
	authorization: Record<string, string>,
	field: string,
	value: string,
): Promise<void> {
	const response = await request.patch(`${stackEnvironment().directusUrl}/items/profile`, {
		headers: authorization,
		data: { [field]: value },
	});
	expect(response.status()).toBe(200);
}

/** Updates one text field of an item of a list, which triggers the cache invalidation flow. */
export async function updateListItemField(
	request: APIRequestContext,
	authorization: Record<string, string>,
	collection: string,
	id: number,
	field: string,
	value: string,
): Promise<void> {
	const response = await request.patch(
		`${stackEnvironment().directusUrl}/items/${collection}/${id}`,
		{ headers: authorization, data: { [field]: value } },
	);
	expect(response.status()).toBe(200);
}

/** One item of a list, as `readListOrder` reads it. */
export interface ListItem {
	readonly id: number;
	readonly label: string;
}

/** Reads the items of a list in the order of the Studio list (by `sort`), with one text field each. */
export async function readListOrder(
	request: APIRequestContext,
	authorization: Record<string, string>,
	collection: string,
	labelField: string,
): Promise<readonly ListItem[]> {
	const response = await request.get(
		`${stackEnvironment().directusUrl}/items/${collection}?fields=id,${labelField}&sort=sort,id&limit=-1`,
		{ headers: authorization },
	);
	expect(response.status()).toBe(200);
	const body: unknown = await response.json();
	const rows =
		typeof body === 'object' && body !== null && 'data' in body && Array.isArray(body.data)
			? body.data
			: [];
	return rows.map((row: unknown) => {
		const id = typeof row === 'object' && row !== null && 'id' in row ? row.id : undefined;
		const label =
			typeof row === 'object' && row !== null ? Reflect.get(row, labelField) : undefined;
		if (typeof id !== 'number' || typeof label !== 'string') {
			throw new Error(`${collection} answered an item without a numeric id or a ${labelField}`);
		}
		return { id, label };
	});
}

/**
 * Moves an item of a list to the place of another, as the Studio does when a
 * row is dragged (`POST /utils/sort/<collection>`), which Directus emits as
 * `items.sort`.
 */
export async function moveListItem(
	request: APIRequestContext,
	authorization: Record<string, string>,
	collection: string,
	item: number,
	to: number,
): Promise<void> {
	const response = await request.post(
		`${stackEnvironment().directusUrl}/utils/sort/${collection}`,
		{ headers: authorization, data: { item, to } },
	);
	expect(response.status()).toBe(200);
}
