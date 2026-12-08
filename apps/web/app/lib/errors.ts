/**
 * Data of the error responses that the root error boundary renders: 404
 * ("command not found", with suggestions) and 503 (content unavailable).
 */

import type { CommandSuggestion } from './suggestions.ts';

export interface NotFoundPayload {
	readonly kind: 'not-found';
	/** What the visitor "typed": the path without its leading slash. */
	readonly command: string;
	readonly suggestions: readonly CommandSuggestion[];
}

export interface UnavailablePayload {
	readonly kind: 'unavailable';
}

/** Seconds a client should wait before retrying a 503 response. */
export const RETRY_AFTER_SECONDS = 30;

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
	return typeof value === 'object' && value !== null;
}

function isSuggestion(value: unknown): value is CommandSuggestion {
	return isRecord(value) && typeof value.command === 'string' && typeof value.path === 'string';
}

export function isNotFoundPayload(value: unknown): value is NotFoundPayload {
	return (
		isRecord(value) &&
		value.kind === 'not-found' &&
		typeof value.command === 'string' &&
		Array.isArray(value.suggestions) &&
		value.suggestions.every(isSuggestion)
	);
}
