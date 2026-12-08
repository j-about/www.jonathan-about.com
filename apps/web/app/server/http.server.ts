/**
 * Plain responses of the resource routes.
 */

/** Text response that no cache stores. */
export function textResponse(
	status: number,
	body: string,
	headers: Record<string, string> = {},
): Response {
	return new Response(body, {
		status,
		headers: {
			'Content-Type': 'text/plain; charset=utf-8',
			'Cache-Control': 'no-store',
			...headers,
		},
	});
}

export function notFoundResponse(): Response {
	return textResponse(404, 'Not Found\n');
}

export function methodNotAllowedResponse(allow: string): Response {
	return textResponse(405, 'Method Not Allowed\n', { Allow: allow });
}
