/**
 * The gate: the black screen with `[ Click to connect ]` and `Skip intro`
 * shown before the intro, once per browser session.
 *
 * Whether the gate shows is decided twice:
 *
 * - on the server, which renders the gate's markup (hidden unless the gate
 *   shows, by `GATE_STYLE` and then by the stylesheet) and the inline script
 *   below only for browsers that have not seen the intro in this session and
 *   are not crawlers;
 * - by that inline script, in `<head>` before first paint: it sets
 *   `data-gate` on `<html>`, which makes the stylesheet show the gate and
 *   hide the terminal, as `GATE_STYLE` hides it before the stylesheet has
 *   loaded, so the page never flashes before the gate. Without JavaScript
 *   the attribute is never set and the page shows as it is.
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
 * When the application cannot start (`app/lib/start.ts`), the inline script
 * lets the visitor through on its own: the recorded connect or skip, or the
 * next one, shows the page as it is without JavaScript, with no intro and no
 * sound, sets the session cookie and moves focus to the main area, as a skip
 * does.
 */

import { CONTENT_ID } from './focus.ts';
import { TERMINAL_CLASS } from './screens.ts';

/** Name of the session cookie that marks the intro as seen. */
export const INTRO_SEEN_COOKIE = 'ja_intro';

/** Value of the session cookie that marks the intro as seen. */
export const INTRO_SEEN_VALUE = 'seen';

/** Attributes of the session cookie that marks the intro as seen, `Secure` aside. */
const INTRO_SEEN_ATTRIBUTES = 'Path=/; SameSite=Lax';

/** Attribute of `<html>` that shows the gate and hides the terminal. */
export const GATE_ATTRIBUTE = 'data-gate';

/** Class of the gate's element. */
export const GATE_CLASS = 'gate';

/**
 * Inline style of `<head>` on a document rendered with the gate, before the
 * stylesheet, which repeats its rules: from the start, the gate's markup is
 * hidden unless `<html>` carries `data-gate`, and the terminal under it is
 * hidden (`visibility: hidden`) while it does. Before the stylesheet has
 * loaded:
 *
 * - a gate that does not show (the intro seen meanwhile) is not rendered, so
 *   no browser shows it and Tab does not reach its controls;
 * - the page under a gate that shows cannot take focus, so Tab reaches the
 *   gate's controls only, and it is not shown where a browser renders the
 *   page before its stylesheet has loaded (Firefox, once a script reads the
 *   layout).
 *
 * The stylesheet shows the terminal again during the last phase of the
 * intro (`REVEAL_ATTRIBUTE`), with a rule of higher specificity.
 */
export const GATE_STYLE = `html:not([${GATE_ATTRIBUTE}]) .${GATE_CLASS}{display:none}html[${GATE_ATTRIBUTE}] .${TERMINAL_CLASS}{visibility:hidden}`;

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
	 * Set when the application cannot start (`app/lib/start.ts`) before it has
	 * taken the gate over; from then on, until the application takes over
	 * after all, a connect or a skip shows the page.
	 */
	failed: boolean;
}

declare global {
	interface Window {
		jaGate?: GateQueue;
	}
}

/**
 * Inline script of `<head>` on a document that shows the gate, after the
 * start script (`START_SCRIPT`, `app/lib/start.ts`) and in the same element.
 * It is a constant of the application: it reads only the cookie and the
 * attributes and ids the application renders. Its key listener is
 * `gateKeyResponse` for the gate, written out: it cancels the keys the rule
 * acts on and records their action. Both listeners capture on the document
 * and are added before the application's scripts run, so they run before the
 * application's listeners; `stopImmediatePropagation` keeps what they record
 * or cancel from reaching the application.
 *
 * It also gives focus to the connect button, at every address, with or
 * without a fragment: at each frame until the button is in the document, then
 * once, in the first rendering update that has it, the gate's first frame:
 * when nothing has focus (`document.activeElement` is the body), the gate
 * shows and the visitor has not moved focus with Tab or a pointer press
 * (`focusMoved`, which the start script sets), the button takes focus without
 * scrolling, with visible focus (`:focus-visible`), before the frame is
 * painted. A key that moves no focus leaves it to do so, Tab included when it
 * finds nothing to focus, as before the gate's markup is parsed (the page
 * under the gate is hidden); after a Tab that focuses an element or a pointer
 * press, focus is the visitor's, on the page after a press away from any
 * control. Once the application has taken over and the button is gone (a
 * connect applied), it stops.
 *
 * Browsers also clear focus when they scroll to the target of the fragment,
 * which takes it from the element that has it then: the button, when that
 * comes after the gate's first frame, or the element the visitor moved focus
 * to.
 *
 * - Chromium scrolls once parsing has ended and the style sheets have loaded,
 *   by the start of its next frame at the latest, before that frame's
 *   animation frame callbacks: at the gate's first frame, before the button
 *   takes focus, unless the end of the document arrives after that frame
 *   (Chromium renders the gate as soon as it is parsed). The load event can
 *   come before or after that scroll.
 * - WebKit scrolls at the end of parsing if the style sheets have loaded by
 *   then, and otherwise in a task it queues once the last of them has loaded.
 *   It renders no frame of a page as sparse as the gate until the resources
 *   that hold its load event have loaded, shortly before or after that
 *   event: the style sheets, the client entry, and a font once the page lays
 *   text out with it, which its preload alone does not do. It therefore
 *   scrolls before that frame and the load event when another of those
 *   resources loads well after the style sheets; just before or just after
 *   that frame, before the load event, when they load together; and after
 *   that frame and the load event when a style sheet is the last of them to
 *   load, well after the others, even with a preloaded font still loading.
 * - Firefox scrolls as soon as it lays the page out with the target parsed,
 *   before its first frame; where a script reads the layout before the style
 *   sheet has loaded, Firefox renders that frame at once, and scrolls only at
 *   the end of parsing or, when the script read the layout once parsing had
 *   ended, at the load event.
 *
 * The start script then gives focus back to the element that had it, the
 * button or the element the visitor moved focus to (`START_SCRIPT`), in a
 * task queued from the load event, which Firefox and WebKit run after that
 * scroll, and again in a task queued from the next frame, which Chromium runs
 * after that scroll when the load event comes first.
 *
 * It replaces what the start script does when the application cannot start
 * (`onFail`) while the gate shows: the gate is kept, and the connect or skip
 * recorded before, or the next one, shows the page as it is without
 * JavaScript: the script removes `data-gate`, focuses the main area
 * (`#content`), lays the page out as the start script does (`showPage`: not
 * split into screens, it scrolls as a document, from the target of the
 * address's fragment, the main area focused on the display) and sets the
 * session cookie, and leaves every event alone from then on. The sound toggle
 * does nothing then, as on a page without JavaScript.
 */
export const GATE_SCRIPT = `(function(){var d=document,w=window,h=d.documentElement,s=w.jaStart;if(("; "+d.cookie).indexOf("; ${INTRO_SEEN_COOKIE}=${INTRO_SEEN_VALUE}")>-1)return;h.setAttribute("${GATE_ATTRIBUTE}","");var q=w.jaGate={actions:[],ready:false,failed:false};function g(a){return a==="connect"||a==="skip"}function o(){var c=d.getElementById("${CONTENT_ID}");q.ready=true;h.removeAttribute("${GATE_ATTRIBUTE}");if(c)c.focus({preventScroll:true});s.showPage();d.cookie="${INTRO_SEEN_COOKIE}=${INTRO_SEEN_VALUE}; ${INTRO_SEEN_ATTRIBUTES}"+(location.protocol==="https:"?"; Secure":"")}s.onFail=function(){if(q.ready)return;q.failed=true;if(q.actions.some(g))o()};function r(e,a){e.stopImmediatePropagation();if(!a)return;if(q.failed&&g(a))o();else q.actions.push(a)}d.addEventListener("click",function(e){var t=e.target,b;if(q.ready)return;b=t&&t.closest?t.closest("[${GATE_ACTION_ATTRIBUTE}]"):null;if(b)r(e,b.getAttribute("${GATE_ACTION_ATTRIBUTE}"))},true);d.addEventListener("keydown",function(e){var k=e.key,t=e.target,a;if(q.ready||e.defaultPrevented)return;if(e.repeat&&(k==="Enter"||k===" ")){e.preventDefault();r(e,null);return}if(e.altKey||e.ctrlKey||e.metaKey)return;a=k==="Escape"?"skip":k==="Enter"&&!(t&&t.closest&&t.closest("${CONTROL_SELECTOR}"))?"connect":null;if(a){e.preventDefault();r(e,a)}},true);function n(){var b;if(s.focusMoved||!h.hasAttribute("${GATE_ATTRIBUTE}"))return;b=d.querySelector("[${GATE_ACTION_ATTRIBUTE}=connect]");if(b){if(!d.activeElement||d.activeElement===d.body)b.focus({preventScroll:true})}else if(!q.ready)w.requestAnimationFrame(n)}w.requestAnimationFrame(n)})();`;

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
