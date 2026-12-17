/**
 * The start of the application, on every document.
 *
 * The server renders the page as it is without JavaScript, and the stylesheet
 * lays it out, while scripting is enabled, as the application will: one
 * window high, the output scrolling on its own until the application splits
 * it into screens (`app/lib/use-screens.ts`). When the application cannot
 * start, nothing would split or manage that layout, so the inline script of
 * `<head>` (`START_SCRIPT`) watches for the failure and then lays the page
 * out as it is without scripting.
 *
 * The application has started once the layout effects of the first commit of
 * the content of `<body>` have run (`ApplicationStart`): the screens laid out
 * and, on a document with the gate, the gate taken over from its inline
 * script (`app/lib/gate.ts`). That content is a Suspense boundary, which
 * React hydrates after the rest of the document.
 */

import { type ReactNode, useLayoutEffect } from 'react';
import { ASCII_ART_BLOCK } from './art-fit.ts';
import { HIDDEN_ATTRIBUTE, SCREENS_ATTRIBUTE, type ScreenPlan, TERMINAL_CLASS } from './screens.ts';

/**
 * Time the application has, after the window's `load` event, to start, in
 * milliseconds. The client entry has run or failed by that event: the time
 * is for hydration.
 */
export const START_TIMEOUT_MS = 3_000;

/** State of the inline script of `<head>`, `window.jaStart`. */
export interface ApplicationStart {
	/** Set by the application once it has started (`markApplicationStarted`). */
	started: boolean;
	/** Set when the inline script finds that the application cannot start. */
	failed: boolean;
	/**
	 * Set by the inline script once the visitor has moved focus, with a Tab
	 * that focuses an element or with a pointer press: from then on, the
	 * gate's inline script leaves focus to them (`GATE_SCRIPT`). A Tab that
	 * finds nothing to focus (the page under the gate is hidden, and the gate
	 * not yet parsed) moves no focus.
	 */
	focusMoved: boolean;
	/**
	 * Lays the page out as it is without scripting: the terminal marked
	 * `data-screens="scroll"`, so the page is not split into screens and
	 * scrolls as a document, with the target of the address's fragment, or
	 * else the block at the top of the output, at the top of the window,
	 * every ASCII logo in the Tab order, as the server renders it, and focus
	 * that the layout leaves on the output or off the display moved to an
	 * element the visitor can see (`START_SCRIPT`).
	 */
	readonly showPage: () => void;
	/**
	 * What the inline script does, once, when it finds that the application
	 * cannot start: `showPage`, unless the gate's inline script has replaced
	 * it with its own rule (`GATE_SCRIPT`).
	 */
	onFail: () => void;
}

declare global {
	interface Window {
		jaStart?: ApplicationStart;
	}
}

/** Module scripts of the document: the client entry. */
const MODULE_SCRIPT_SELECTOR = 'script[type=module]';

/** Module scripts of the document and the static imports it preloads. */
const MODULE_SELECTOR = `${MODULE_SCRIPT_SELECTOR},link[rel=modulepreload]`;

/**
 * Layout of the page when the application cannot start: not split into
 * screens, it scrolls as a document, as without scripting.
 */
const FALLBACK_LAYOUT: ScreenPlan['mode'] = 'scroll';

/**
 * Inline script of `<head>`, on every document, before the gate's
 * (`GATE_SCRIPT`). It is a constant of the application: it reads only the
 * attributes and classes the application renders.
 *
 * Its `error` listener, on the window in the capture phase, sees the errors
 * that say the application cannot start, the same in Chromium, Firefox and
 * WebKit: an `error` event at a module script, which a browser fires when
 * the script or one of its static imports fails to load (network error,
 * blocked request, error status, wrong type), and an uncaught error thrown by
 * the code of a module script or of a module the document preloads
 * (`ErrorEvent.filename`) before the application has started: while a
 * browser evaluates them, or while the application starts. Errors of other
 * elements and of other scripts (the consent and analytics scripts, the tags
 * Tag Manager adds) are not the application's. When the application has
 * still not started `START_TIMEOUT_MS` after the window's `load` event, which
 * comes after the module script has run or failed, the script concludes the
 * same. It then calls `onFail`, once: by default `showPage`.
 *
 * It applies the focus rule of the application (`app/lib/focus.ts`): focus
 * stays on something the visitor can see. Where it moves focus, it moves it,
 * without scrolling, to the target of the address's fragment (`:target`) if
 * it is on the display, and else to the first block on the display (some of
 * it inside the window, not on a hidden screen), which takes focus until it
 * loses it (`tabindex="-1"`) when it does not take focus on its own, and is
 * left as it was when it cannot take focus (hidden, as the page under the
 * gate is).
 *
 * `showPage` keeps what the visitor sees at the top: the target of the
 * fragment is scrolled into view, as a browser does on load; otherwise, when
 * the output has been scrolled, the first block not above its top edge is
 * scrolled to the top of the window. Before the document has loaded, the
 * scroll waits for its `load` event: the stylesheet and the fonts, which
 * change where things are, have loaded by then. It also puts every ASCII logo
 * back in the Tab order, as the server renders it: the application takes a
 * logo out of it while it does not scroll, and nothing fits the logos of a
 * page laid out without the application, which can then scroll
 * (`app/lib/art-fit.ts`). Focus on the output, which no longer scrolls and
 * which a browser would then leave for the document (Firefox lets Tab focus
 * the output while it scrolls), moves at once by the rule, the element
 * scrolled to the top standing for the target. Once the page has scrolled
 * (or, with nothing to scroll to, once it is laid out and has loaded), focus
 * on an element off the display moves the same way; focus on the document
 * stays there.
 *
 * It also keeps focus where it was when the browser clears it as it scrolls
 * to the target of the address's fragment, which Chromium and WebKit do once
 * the page has been parsed and its style sheets have loaded, and Firefox can
 * do as late as the `load` event: after the visitor may have moved focus.
 * Firefox and WebKit have done so before the tasks queued from the `load`
 * event run; Chromium does so by the start of its next frame, before that
 * frame's animation frame callbacks, which can come after the `load` event
 * and after the tasks queued from it. The script notes the element that focus
 * leaves for nothing (a `focusout` with no `relatedTarget`), unless the
 * visitor moved focus away from it to nothing, with Tab out of the page or a
 * pointer pressed away from any control: the first change of focus in the
 * task of a Tab or a pointer press is the visitor's (`focusMoved` records
 * that they pressed a pointer, or that a Tab focused an element). It forgets
 * the element once something takes focus or the visitor presses a pointer,
 * which puts focus where they press it. In a task queued from the `load`
 * event, and again in a task queued from an animation frame callback of the
 * next frame, when nothing has focus (`document.activeElement` is the body)
 * and that element is still in the document, focus moves back to it, without
 * scrolling, unless it is on a hidden screen. When it is there, when it no
 * longer takes focus (a block that took focus only until it lost it), or when
 * it is then off the display, with nothing of it inside the window (the page
 * has scrolled away from it to the target, or a skip link shows only while it
 * has focus), focus moves on as the rule above says. The script never moves
 * focus away from an element that had it when the task began.
 */
export const START_SCRIPT = `(function(){var d=document,w=window,c=null,v=false,j=false,s=w.jaStart={started:false,failed:false,focusMoved:false,showPage:p,onFail:p};function p(){var t=d.querySelector(".${TERMINAL_CLASS}"),o=t&&t.querySelector("[data-output]"),a=d.querySelector(":target"),x=o&&d.activeElement===o,r;if(!t)return;if(!a&&o&&o.scrollTop>0){r=o.getBoundingClientRect().top;a=[].filter.call(o.querySelectorAll("[data-block]"),function(b){return b.getBoundingClientRect().bottom>r})[0]}t.setAttribute("${SCREENS_ATTRIBUTE}","${FALLBACK_LAYOUT}");[].forEach.call(t.querySelectorAll("[data-block=${ASCII_ART_BLOCK}]"),function(b){b.tabIndex=0});if(x)g(a);if(d.readyState==="complete")y();else w.addEventListener("load",y);function y(){var e;if(a)a.scrollIntoView();e=d.activeElement;if(e&&e!==d.body&&!n(e))g(a)}}function f(){if(s.started||s.failed)return;s.failed=true;s.onFail()}function m(u){return[].some.call(d.querySelectorAll("${MODULE_SELECTOR}"),function(l){return(l.src||l.href)===u})}w.addEventListener("error",function(e){var t=e.target;if(t&&t.nodeType===1?t.matches("${MODULE_SCRIPT_SELECTOR}"):m(e.filename))f()},true);function k(){v=true;setTimeout(function(){v=j=false})}d.addEventListener("mousedown",function(){c=null;s.focusMoved=true;k()},true);d.addEventListener("keydown",function(e){if(e.key==="Tab"){j=true;k()}},true);d.addEventListener("focusin",function(){c=null;v=false;if(j)s.focusMoved=true;j=false},true);d.addEventListener("focusout",function(e){if(!e.relatedTarget)c=v?null:e.target;v=false},true);function n(e){var r=e.getBoundingClientRect();return!e.closest("[${HIDDEN_ATTRIBUTE}]")&&r.bottom>0&&r.top<w.innerHeight}function h(e){var t;if(!e)return;t=!e.hasAttribute("tabindex");if(t)e.tabIndex=-1;e.focus({preventScroll:true});if(!t)return;if(d.activeElement!==e)e.removeAttribute("tabindex");else e.addEventListener("blur",function(){if(e.getAttribute("tabindex")==="-1")e.removeAttribute("tabindex")},{once:true})}function g(e){h(e&&n(e)?e:[].filter.call(d.querySelectorAll("[data-block]"),n)[0])}function z(){var a=d.activeElement,e=c;if(!e||!e.isConnected||a&&a!==d.body)return;if(!e.closest("[${HIDDEN_ATTRIBUTE}]")){e.focus({preventScroll:true});if(d.activeElement===e&&n(e))return}g(d.querySelector(":target"))}w.addEventListener("load",function(){setTimeout(f,${START_TIMEOUT_MS});setTimeout(z);w.requestAnimationFrame(function(){setTimeout(z)})})})();`;

/**
 * Tells the inline script that the application has started: from then on,
 * the errors it sees and its timer leave the page to the application. After
 * a late start, once the inline script has laid the page out as without
 * scripting, the application lays it out again (`app/lib/use-screens.ts`).
 */
export function markApplicationStarted(): void {
	const start = window.jaStart;
	if (start !== undefined) {
		start.started = true;
	}
}

/**
 * The content of `<body>`. Layout effects run from the leaves up, so its own
 * runs once those of everything it holds have run, in the commit that
 * hydrates it: the application has then started.
 */
export function ApplicationStart({ children }: { readonly children: ReactNode }): ReactNode {
	useLayoutEffect(markApplicationStarted, []);
	return children;
}
