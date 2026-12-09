/**
 * Interface strings of the pages shown without content: the 503 page, and
 * the 500 page when `site_settings` cannot be read either. Like the text of
 * these pages, they are fixed in the code, since `site_settings` is what
 * cannot be read.
 */

import type { InterfaceLabels } from './content.ts';

/** Labels of the terminal window around a page: skip link, screens and status bar. */
export type TerminalLabels = Pick<
	InterfaceLabels,
	| 'skipLink'
	| 'screenAnnouncement'
	| 'previous'
	| 'next'
	| 'sound'
	| 'soundOn'
	| 'soundOff'
	| 'replay'
	| 'legal'
	| 'cookieSettings'
>;

export const STATIC_LABELS: TerminalLabels = {
	skipLink: 'Skip to content',
	screenAnnouncement: 'Screen {position} of {count}',
	previous: 'previous',
	next: 'next',
	sound: 'sound',
	soundOn: 'on',
	soundOff: 'off',
	replay: 'replay',
	legal: 'legal',
	cookieSettings: 'cookie settings',
};
