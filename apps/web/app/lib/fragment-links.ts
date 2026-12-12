/**
 * Links of the output to a fragment of the output: the contents of `/legal`,
 * a Markdown link to a section of the page.
 *
 * Followed by the browser, such a link creates a history entry without state
 * that the router learns of only from `popstate`, as it learns of Back and
 * Forward (`app/lib/scroll.ts` gives the entry a key), and Firefox does not
 * even report a link to the fragment the address already names.
 * `useFragmentLinks` therefore follows these links on the client, as the
 * website's other links are followed: a new history entry with a key of its
 * own, or the current entry replaced when the link names the address shown,
 * as the browser does. The terminal then shows the target's screen and moves
 * focus to it (`app/lib/use-screens.ts`).
 *
 * The browser keeps every other link: one opened elsewhere (a modifier key,
 * another button, a `target`), a download, and a link whose fragment names
 * nothing in its output, such as the skip link. For such a fragment, the
 * terminal keeps the screen of the address and the focus that the browser
 * gives the element named, the main area for the skip link, and moves only
 * focus that the visitor cannot see (`app/lib/use-screens.ts`).
 */

import { type RefObject, useEffect } from 'react';
import { type Path, useNavigate } from 'react-router';

/** The address a link is resolved against: `window.location`. */
export type LinkBase = Pick<Location, 'href' | 'origin' | 'pathname' | 'search'>;

/** Where a link to a fragment of the output leads, and whether it replaces the current entry. */
export interface FragmentNavigation {
	readonly to: Path;
	readonly replace: boolean;
}

/** The element of `output` that the fragment `hash` (`#id`) names, `null` when there is none. */
export function fragmentTarget(output: Element, hash: string): HTMLElement | null {
	let id: string;
	try {
		id = decodeURIComponent(hash.slice(1));
	} catch {
		return null;
	}
	if (id === '') {
		return null;
	}
	const target = output.ownerDocument.getElementById(id);
	return target !== null && output.contains(target) ? target : null;
}

/** Whether `event` activates a link in place: the main button, no modifier key, not handled yet. */
function activatesInPlace(event: MouseEvent): boolean {
	return (
		!event.defaultPrevented &&
		event.button === 0 &&
		!event.altKey &&
		!event.ctrlKey &&
		!event.metaKey &&
		!event.shiftKey
	);
}

/**
 * The navigation that the click `event` asks for when it activates a link of
 * an output to a fragment of that output, at the address `base`; `null` for
 * any other click.
 */
export function fragmentNavigation(event: MouseEvent, base: LinkBase): FragmentNavigation | null {
	const origin = event.target;
	if (!(origin instanceof Element) || !activatesInPlace(event)) {
		return null;
	}
	const link = origin.closest('a[href]');
	const output = link?.closest('[data-output]') ?? null;
	if (
		!(link instanceof HTMLAnchorElement) ||
		output === null ||
		(link.target !== '' && link.target !== '_self') ||
		link.hasAttribute('download')
	) {
		return null;
	}
	const url = new URL(link.href);
	if (
		url.origin !== base.origin ||
		url.pathname !== base.pathname ||
		url.search !== base.search ||
		fragmentTarget(output, url.hash) === null
	) {
		return null;
	}
	return {
		to: { pathname: url.pathname, search: url.search, hash: url.hash },
		replace: url.href === base.href,
	};
}

/** Follows the links of the outputs in `terminalRef` to a fragment of their output on the client. */
export function useFragmentLinks(terminalRef: RefObject<HTMLElement | null>): void {
	const navigate = useNavigate();
	useEffect(() => {
		const terminal = terminalRef.current;
		if (terminal === null) {
			return;
		}
		const onClick = (event: MouseEvent): void => {
			const navigation = fragmentNavigation(event, window.location);
			if (navigation !== null) {
				event.preventDefault();
				void navigate(navigation.to, { replace: navigation.replace });
			}
		};
		terminal.addEventListener('click', onClick);
		return () => {
			terminal.removeEventListener('click', onClick);
		};
	}, [navigate, terminalRef]);
}
