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
 * per browser session whatever the page and the tab.
 *
 * Until the application handles the gate, the inline script stands in for
 * it: it applies the gate's key rule (`gateKeyResponse`) to every key press
 * and records, in `window.jaGate`, the connect and skip actions the rule
 * calls for and the clicks on the gate's buttons (`data-gate-action`):
 * `[ Click to connect ]`, `Skip intro` and the sound toggle. Once it can act,
 * the gate applies the last sound choice recorded, then the last connect or
 * skip. An event the inline script records or cancels is its alone: it
 * stops there, so the application never handles it a second time, and a
 * cancelled `keydown` produces no `keypress` and no click. Enter on a
 * focused control is left to the control, whose click is recorded or, once
 * the application handles the gate, runs: the Enter that connects never also
 * presses `Skip intro`, which has focus once the intro starts.
 *
 * When the application cannot take the gate over (its module script fails to
 * load or to evaluate, or it has not taken over `GATE_TAKEOVER_TIMEOUT_MS`
 * after the window's `load` event), the inline script lets the visitor
 * through on its own: the recorded connect or skip, or the next one, shows
 * the page as it is without JavaScript, with no intro and no sound, sets the
 * session cookie and moves focus to the main area, as a skip does.
 */

import { CONTENT_ID } from './focus.ts';
import { SCREENS_ATTRIBUTE, type ScreenPlan, TERMINAL_CLASS } from './screens.ts';

/** Name of the session cookie that marks the intro as seen. */
export const INTRO_SEEN_COOKIE = 'ja_intro';

/** Value of the session cookie that marks the intro as seen. */
export const INTRO_SEEN_VALUE = 'seen';

/** Attributes of the session cookie that marks the intro as seen, `Secure` aside. */
const INTRO_SEEN_ATTRIBUTES = 'Path=/; SameSite=Lax';

/**
 * Time the application has, after the window's `load` event, to take the
 * gate over (`takeQueuedGateActions`), in milliseconds. The client entry has
 * run or failed by that event: the time is for hydration.
 */
export const GATE_TAKEOVER_TIMEOUT_MS = 3_000;

/** Attribute of `<html>` that shows the gate and hides the terminal. */
export const GATE_ATTRIBUTE = 'data-gate';

/**
 * Attribute of `<html>` set during the last phase of the intro, with
 * `data-gate`: the gate turns transparent and the terminal shows under the
 * intro's layer, which fades out.
 */
export const REVEAL_ATTRIBUTE = 'data-intro-reveal';

/**
 * Attribute of the gate's buttons naming their action, which the inline
 * script records when one is clicked before the application handles the gate.
 */
export const GATE_ACTION_ATTRIBUTE = 'data-gate-action';

export type GateAction = 'connect' | 'skip';

/**
 * Action of the gate's sound toggle (`data-gate-action`): the state a click
 * turns the sound to, opposite to the state the toggle shows.
 */
export type GateSoundAction = 'sound-on' | 'sound-off';

/** The action of the gate's sound toggle while it shows `enabled`. */
export function gateSoundAction(enabled: boolean): GateSoundAction {
	return enabled ? 'sound-off' : 'sound-on';
}

/** Elements that handle Enter themselves: Enter on one of them is not the gate's. */
export const CONTROL_SELECTOR = 'button, a[href], input, select, textarea';

/**
 * What a key press does while the gate or the intro shows:
 *
 * - `none`: nothing, the browser handles it (Tab, Space or Enter on a
 *   control, which clicks it);
 * - `cancel`: it is cancelled, because it repeats Enter or Space held down: a
 *   key held down acts once;
 * - `connect` or `skip`: it is cancelled and connects or skips.
 */
export type GateKeyResponse = 'none' | 'cancel' | GateAction;

/** What the gate's key rule reads of a `keydown` event. */
export type GateKeyEvent = Pick<
	KeyboardEvent,
	'key' | 'repeat' | 'altKey' | 'ctrlKey' | 'metaKey' | 'defaultPrevented' | 'target'
>;

/**
 * The gate's key rule: Escape skips, on the gate and during the intro; Enter
 * connects on the gate unless a control has focus; the repeats of a held
 * Enter or Space are cancelled. A key with Alt, Control or Meta, or already
 * cancelled, is not the gate's. `GATE_SCRIPT` applies the same rule until
 * the application handles the gate.
 */
export function gateKeyResponse(event: GateKeyEvent, overlay: 'gate' | 'intro'): GateKeyResponse {
	if (event.defaultPrevented) {
		return 'none';
	}
	if (event.repeat && (event.key === 'Enter' || event.key === ' ')) {
		return 'cancel';
	}
	if (event.altKey || event.ctrlKey || event.metaKey) {
		return 'none';
	}
	if (event.key === 'Escape') {
		return 'skip';
	}
	const onControl =
		event.target instanceof Element && event.target.closest(CONTROL_SELECTOR) !== null;
	return event.key === 'Enter' && overlay === 'gate' && !onControl ? 'connect' : 'none';
}

/** Actions recorded by the inline script before the application handles the gate. */
export interface GateQueue {
	/** Values of `data-gate-action`: a `GateAction` or a `GateSoundAction`. */
	readonly actions: string[];
	/**
	 * Set once the inline script leaves every event alone: the application
	 * handles the gate's keys and clicks itself, or the inline script has
	 * shown the page because the application could not.
	 */
	ready: boolean;
	/**
	 * Set when the inline script finds that the application cannot take the
	 * gate over; from then on, until the application takes over after all, a
	 * connect or a skip shows the page.
	 */
	failed: boolean;
}

declare global {
	interface Window {
		jaGate?: GateQueue;
	}
}

/** Module scripts of the document: the client entry. */
const MODULE_SCRIPT_SELECTOR = 'script[type=module]';

/** Module scripts of the document and the static imports it preloads. */
const MODULE_SELECTOR = `${MODULE_SCRIPT_SELECTOR},link[rel=modulepreload]`;

/**
 * Layout of the page the inline script shows: not split into screens, it
 * scrolls as a document, as without scripting.
 */
const SHOWN_PAGE_LAYOUT: ScreenPlan['mode'] = 'scroll';

/**
 * Inline script of `<head>`. It is a constant of the application: it reads
 * only the cookie and the attributes and ids the application renders. Its key
 * listener is `gateKeyResponse` for the gate, written out: it cancels the
 * keys the rule acts on and records their action. Both listeners capture on
 * the document and are added before the application's scripts run, so they
 * run before the application's listeners; `stopImmediatePropagation` keeps
 * what they record or cancel from reaching the application.
 *
 * Its `error` listener, on the window in the capture phase, sees the errors
 * that say the application cannot take the gate over, the same in Chromium,
 * Firefox and WebKit: an `error` event at a module script, which a browser
 * fires when the script or one of its static imports fails to load (network
 * error, blocked request, error status, wrong type), and an uncaught error
 * thrown by the code of a module script or of a module the document preloads
 * (`ErrorEvent.filename`) before the application takes over: while a browser
 * evaluates them, or while the application starts. Errors of other elements
 * and of other scripts (the consent and analytics scripts, the tags Tag
 * Manager adds) are not the application's. When the application has still not
 * taken over `GATE_TAKEOVER_TIMEOUT_MS` after the window's `load` event,
 * which comes after the module script has run or failed, the script concludes
 * the same. It then shows the page for the recorded connect or skip, or for
 * the next one, as it is without JavaScript: it marks the terminal
 * `data-screens="scroll"`, so the page is laid out as a document that
 * scrolls, removes `data-gate`, scrolls to the target of the address's
 * fragment (`:target`) as a browser does on load, sets the session cookie and
 * focuses the main area (`#content`), and leaves every event alone from then
 * on. The sound toggle does nothing then, as on a page without JavaScript.
 */
export const GATE_SCRIPT = `(function(){var d=document,w=window,h=d.documentElement;if(("; "+d.cookie).indexOf("; ${INTRO_SEEN_COOKIE}=${INTRO_SEEN_VALUE}")>-1)return;h.setAttribute("${GATE_ATTRIBUTE}","");var q=w.jaGate={actions:[],ready:false,failed:false};function g(a){return a==="connect"||a==="skip"}function o(){var c=d.getElementById("${CONTENT_ID}"),p=d.querySelector(".${TERMINAL_CLASS}"),t;q.ready=true;if(p)p.setAttribute("${SCREENS_ATTRIBUTE}","${SHOWN_PAGE_LAYOUT}");h.removeAttribute("${GATE_ATTRIBUTE}");t=d.querySelector(":target");if(t)t.scrollIntoView();d.cookie="${INTRO_SEEN_COOKIE}=${INTRO_SEEN_VALUE}; ${INTRO_SEEN_ATTRIBUTES}"+(location.protocol==="https:"?"; Secure":"");if(c)c.focus({preventScroll:true})}function f(){if(q.ready||q.failed)return;q.failed=true;if(q.actions.some(g))o()}function m(u){return[].some.call(d.querySelectorAll("${MODULE_SELECTOR}"),function(l){return(l.src||l.href)===u})}function r(e,a){e.stopImmediatePropagation();if(!a)return;if(q.failed&&g(a))o();else q.actions.push(a)}w.addEventListener("error",function(e){var t=e.target;if(t&&t.nodeType===1?t.matches("${MODULE_SCRIPT_SELECTOR}"):m(e.filename))f()},true);w.addEventListener("load",function(){setTimeout(f,${GATE_TAKEOVER_TIMEOUT_MS})});d.addEventListener("click",function(e){var t=e.target,b;if(q.ready)return;b=t&&t.closest?t.closest("[${GATE_ACTION_ATTRIBUTE}]"):null;if(b)r(e,b.getAttribute("${GATE_ACTION_ATTRIBUTE}"))},true);d.addEventListener("keydown",function(e){var k=e.key,t=e.target,a;if(q.ready||e.defaultPrevented)return;if(e.repeat&&(k==="Enter"||k===" ")){e.preventDefault();r(e,null);return}if(e.altKey||e.ctrlKey||e.metaKey)return;a=k==="Escape"?"skip":k==="Enter"&&!(t&&t.closest&&t.closest("${CONTROL_SELECTOR}"))?"connect":null;if(a){e.preventDefault();r(e,a)}},true)})();`;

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
	document.cookie = `${INTRO_SEEN_COOKIE}=${INTRO_SEEN_VALUE}; ${INTRO_SEEN_ATTRIBUTES}${secure}`;
}

/** What the inline script recorded before the application handled the gate. */
export interface QueuedGateActions {
	/** The last connect or skip, if any. */
	readonly action: GateAction | null;
	/** The sound state the last click on the sound toggle asked for, if any. */
	readonly soundEnabled: boolean | null;
}

function isGateAction(action: string): action is GateAction {
	return action === 'connect' || action === 'skip';
}

function isGateSoundAction(action: string): action is GateSoundAction {
	return action === 'sound-on' || action === 'sound-off';
}

/**
 * The actions recorded by the inline script, once; the inline script then
 * leaves every event to the application, which handles the gate's keys and
 * clicks from this moment on.
 */
export function takeQueuedGateActions(): QueuedGateActions {
	const queue = window.jaGate;
	if (queue === undefined) {
		return { action: null, soundEnabled: null };
	}
	queue.ready = true;
	const actions = queue.actions.splice(0);
	const sound = actions.findLast(isGateSoundAction);
	return {
		action: actions.findLast(isGateAction) ?? null,
		soundEnabled: sound === undefined ? null : sound === 'sound-on',
	};
}
