/**
 * Content as the pages render it: the Directus items after validation and
 * normalisation by `app/server/content.server.ts`. Every URL in these types has
 * been validated and every Markdown field parsed into the safe subset.
 */

import type { IntroContent } from '@jonathan-about/intro';
import type { SiteSettingsUiCommandHelpItem } from '@jonathan-about/shared/content';
import type { SafeLink } from './links.ts';
import type { SafeMarkdown } from './markdown.ts';

/** A file of `directus_files` that the website serves under `/media/<id>/<version>`. */
export interface MediaFile {
	readonly id: string;
	/** Changes whenever the file changes (derived from `modified_on`, or `uploaded_on`). */
	readonly version: string;
}

/** Interface strings of `site_settings`. */
export interface InterfaceLabels {
	readonly gateConnect: string;
	readonly skipIntro: string;
	readonly skipLink: string;
	/** Announcement of a screen change, with `{position}` and `{count}` to fill in. */
	readonly screenAnnouncement: string;
	readonly previous: string;
	readonly next: string;
	readonly sound: string;
	/** State shown after the sound toggle's label, and printed by `sound`, while sound is on. */
	readonly soundOn: string;
	/** The same while sound is off. */
	readonly soundOff: string;
	readonly replay: string;
	/** Printed by `replay` when there is no intro to play. */
	readonly replayUnavailable: string;
	readonly legal: string;
	readonly cookieSettings: string;
	/** Shown in place of the end month of an ongoing education entry. */
	readonly ongoing: string;
	readonly commandPlaceholder: string;
	/** Label of the button beside the command line that runs `help`. */
	readonly help: string;
	readonly notFound: string;
	readonly suggestions: string;
}

export type CommandHelpEntry = SiteSettingsUiCommandHelpItem;

/** Google Tag Manager and Cookiebot IDs; present only when both are set. */
export interface TrackingIds {
	readonly gtmContainerId: string;
	readonly cookiebotId: string;
}

export interface SiteContent {
	readonly id: number;
	readonly name: string;
	readonly defaultTitle: string;
	readonly defaultDescription: string;
	readonly defaultShareImage: MediaFile | null;
	readonly xCreator: string;
	readonly tracking: TrackingIds | null;
	/** Validated HTTPS origins added to the Content-Security-Policy. */
	readonly cspExtraOrigins: readonly string[];
	readonly labels: InterfaceLabels;
	readonly commandHelp: readonly CommandHelpEntry[];
}

export interface ProfileContent {
	readonly id: number;
	readonly fullName: string;
	readonly jobTitle: string;
	readonly expertise: readonly string[];
	/** E.164 phone number. */
	readonly phone: string;
	readonly email: string;
}

export interface PageEntry {
	readonly id: number;
	/** Path of the page, for example `/skills`. */
	readonly route: string;
	/** Menu button and typed command, for example `skills`. */
	readonly command: string;
	readonly showInMenu: boolean;
	readonly seoTitle: string;
	readonly seoDescription: string;
	readonly shareImage: MediaFile | null;
}

/** Content every page needs: settings, profile, pages and intro, loaded together. */
export interface LayoutContent {
	readonly site: SiteContent;
	readonly profile: ProfileContent;
	/** Pages the website renders, in menu order. */
	readonly pages: readonly PageEntry[];
	/** Texts and timing of the intro; `null` when the settings cannot make an intro. */
	readonly intro: IntroContent | null;
}

export interface SkillContent {
	readonly id: number;
	readonly name: string;
}

export interface SkillGroupContent {
	readonly id: number;
	readonly category: string;
	readonly matrixAlias: string;
	readonly skills: readonly SkillContent[];
}

export interface ProjectContent {
	readonly id: number;
	readonly slug: string;
	readonly title: string;
	readonly description: SafeMarkdown;
	readonly website: SafeLink | null;
	readonly github: SafeLink | null;
	/** Monospace art, whitespace preserved; `null` when the project has none. */
	readonly asciiLogo: string | null;
	readonly seoTitle: string;
	readonly seoDescription: string;
}

export interface EducationContent {
	readonly id: number;
	readonly school: string;
	readonly degree: string;
	readonly fieldOfStudy: string;
	/** `YYYY-MM`. */
	readonly startMonth: string;
	/** `YYYY-MM`, or `null` while ongoing. */
	readonly endMonth: string | null;
}

export interface ContactLinkContent {
	readonly id: number;
	readonly label: string;
	readonly link: SafeLink;
}

export interface LegalSectionContent {
	readonly id: number;
	readonly slug: string;
	readonly title: string;
	readonly body: SafeMarkdown;
}
