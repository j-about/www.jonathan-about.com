/**
 * Whether a response carries the gate (`app/lib/gate.ts`): only for browsers
 * that have not seen the intro in this browser session. Crawlers get the page
 * itself, and preview mode (the Studio's Visual Editor) never shows the gate.
 * The inline script of `<head>` then decides again in the browser, from the
 * same session cookie, before first paint.
 */

import { isbot } from 'isbot';
import { INTRO_SEEN_COOKIE, INTRO_SEEN_VALUE } from '../lib/gate.ts';
import { readCookie } from './tokens.server.ts';

/** The request headers the decision reads. */
export interface GateRequest {
	readonly headers: { get(name: string): string | null };
}

export function showsGate(request: GateRequest, preview: boolean): boolean {
	if (preview) {
		return false;
	}
	const userAgent = request.headers.get('user-agent');
	if (userAgent === null || isbot(userAgent)) {
		return false;
	}
	return readCookie(request.headers.get('cookie'), INTRO_SEEN_COOKIE) !== INTRO_SEEN_VALUE;
}
