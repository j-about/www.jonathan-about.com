/**
 * Revalidation of loader data on client-side navigation.
 *
 * `?page=n` only selects a screen of the page (`app/lib/screens.ts`), so a
 * navigation that changes nothing else keeps the loaded data instead of
 * fetching it again.
 */

import type { ShouldRevalidateFunctionArgs } from 'react-router';

/** Search parameters of `url` without `page`, sorted. */
function searchWithoutPage(url: URL): string {
	const parameters = new URLSearchParams(url.search);
	parameters.delete('page');
	parameters.sort();
	return parameters.toString();
}

export function ignorePageParameter({
	currentUrl,
	nextUrl,
	formMethod,
	defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs): boolean {
	if (
		formMethod === undefined &&
		currentUrl.pathname === nextUrl.pathname &&
		searchWithoutPage(currentUrl) === searchWithoutPage(nextUrl)
	) {
		return false;
	}
	return defaultShouldRevalidate;
}
