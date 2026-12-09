/**
 * The gate: the black screen with `[ Click to connect ]` and `Skip intro`
 * shown before the intro, once per browser session.
 *
 * Whether the gate shows is decided twice:
 *
 * - on the server, which renders the gate's markup (hidden by the stylesheet)
 *   and the inline script below only for browsers that have not seen the
 *   intro in this session and are not crawlers;
 * - by that inline script, in `<head>` before first paint: it sets
 *   `data-gate` on `<html>`, which makes the stylesheet show the gate and
 *   hide the terminal, so the page never flashes before the gate. Without
 *   JavaScript the attribute is never set and the page shows as it is.
 *
 * The session marker is a session cookie (no expiry), so the gate shows once
 * per browser session whatever the page and the tab. Until the application
 * has hydrated, the inline script records clicks on the gate's buttons and
 * the Enter and Escape keys in `window.jaGate`, and the gate replays the last
 * of them once it can act.
 */

/** Name of the session cookie that marks the intro as seen. */
export const INTRO_SEEN_COOKIE = 'ja_intro';

/** Value of the session cookie that marks the intro as seen. */
export const INTRO_SEEN_VALUE = 'seen';

/** Attribute of `<html>` that shows the gate and hides the terminal. */
export const GATE_ATTRIBUTE = 'data-gate';

/**
 * Attribute of `<html>` set during the last phase of the intro, with
 * `data-gate`: the gate turns transparent and the terminal shows under the
 * intro's layer, which fades out.
 */
export const REVEAL_ATTRIBUTE = 'data-intro-reveal';

/** Attribute of the gate's buttons naming the action recorded before hydration. */
export const GATE_ACTION_ATTRIBUTE = 'data-gate-action';

export type GateAction = 'connect' | 'skip';

/** Actions recorded by the inline script before the application hydrates. */
export interface GateQueue {
	readonly actions: string[];
	/** Set once the application handles the gate itself; the inline script then stops recording. */
	ready: boolean;
}

declare global {
	interface Window {
		jaGate?: GateQueue;
	}
}

/**
 * Inline script of `<head>`. It is a constant of the application: it reads
 * only the cookie and the attributes the application renders.
 */
export const GATE_SCRIPT = `(function(){var d=document;if(("; "+d.cookie).indexOf("; ${INTRO_SEEN_COOKIE}=${INTRO_SEEN_VALUE}")>-1)return;d.documentElement.setAttribute("${GATE_ATTRIBUTE}","");var q=window.jaGate={actions:[],ready:false};function r(a){if(!q.ready)q.actions.push(a)}d.addEventListener("click",function(e){var t=e.target,b=t&&t.closest?t.closest("[${GATE_ACTION_ATTRIBUTE}]"):null;if(b)r(b.getAttribute("${GATE_ACTION_ATTRIBUTE}"))},true);d.addEventListener("keydown",function(e){if(e.key==="Enter")r("connect");else if(e.key==="Escape")r("skip")},true)})();`;

/** Whether a `Cookie` header or `document.cookie` marks the intro as seen. */
export function introSeen(cookies: string | null): boolean {
	if (cookies === null) {
		return false;
	}
	return cookies
		.split(';')
		.some((cookie) => cookie.trim() === `${INTRO_SEEN_COOKIE}=${INTRO_SEEN_VALUE}`);
}

/** Marks the intro as seen for the rest of the browser session. */
export function markIntroSeen(): void {
	const secure = window.location.protocol === 'https:' ? '; Secure' : '';
	// biome-ignore lint/suspicious/noDocumentCookie: a session cookie is the session marker; the Cookie Store API is not available in every supported browser.
	document.cookie = `${INTRO_SEEN_COOKIE}=${INTRO_SEEN_VALUE}; Path=/; SameSite=Lax${secure}`;
}

/** The last action recorded before hydration, if any; recording stops. */
export function takeQueuedGateAction(): GateAction | null {
	const queue = window.jaGate;
	if (queue === undefined) {
		return null;
	}
	queue.ready = true;
	const last = queue.actions.at(-1);
	queue.actions.length = 0;
	return last === 'connect' || last === 'skip' ? last : null;
}
