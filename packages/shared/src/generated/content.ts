/**
 * Types of the content model, generated from the versioned Directus schema
 * (apps/directus/sync/directus/default/schema) by `pnpm types:generate`.
 * The CI fails when this file differs from what the command produces.
 */

import type { DirectusFile } from '@directus/sdk';

/** Links shown on /contact. */
export interface ContactLink {
	/** ID */
	id: number;
	/** Order */
	sort: number | null;
	/** Label */
	label: string;
	/** URL. https:// link, tel: link in E.164 (tel:+33183644580) or mailto: link. */
	url: string;
}

/** Entries shown on /education, in the order of this list. A new entry takes the place of its dates, most recent first; drag the rows to change the order. */
export interface Education {
	/** ID */
	id: number;
	/** Order */
	sort: number | null;
	/** School */
	school: string;
	/** Degree */
	degree: string;
	/** Field of study */
	field_of_study: string;
	/** Start month */
	start_month: string;
	/** End month. Leave empty while it is ongoing. */
	end_month: string | null;
}

/** Texts and timings of the intro sequence. All times are in milliseconds. */
export interface IntroSettings {
	/** ID */
	id: number;
	/** Title. Name shown in phase 3, on a single line: 17 characters at most, spaces included, so that its letters stay readable on the smallest phones. Empty: the profile name in capitals; if it is longer than 17 characters, enter a shorter form here. */
	title_text: string | null;
	/** Traced number. Number traced in phase 6. Empty: the profile phone in international format. */
	traced_number: string | null;
	/** Dive digit index. Position of the digit the camera dives into, counting digits only and starting at 0. Empty: the last digit. */
	dive_digit_index: number | null;
	/** Phase 1 duration. Rain columns start from the top edge until full density. */
	phase1_duration_ms: number;
	/** Phase 2 duration. Full digital rain. */
	phase2_duration_ms: number;
	/** Phase 3 duration. Trails fade, the name resolves, holds and drops out. */
	phase3_duration_ms: number;
	/** Trails faded at. Offset from the start of phase 3. */
	phase3_trail_fade_end_ms: number;
	/** First letter appears at. Offset from the start of phase 3. */
	phase3_letters_in_start_ms: number;
	/** Last letter appears at. Offset from the start of phase 3. */
	phase3_letters_in_end_ms: number;
	/** Letters start dropping out at. Offset from the start of phase 3; the letters are gone at the end of the phase. */
	phase3_letters_out_start_ms: number;
	/** Phase 4 duration. Black screen with the blinking cursor. */
	phase4_duration_ms: number;
	/** Cursor blink half period. Time the cursor stays on (and then off). */
	cursor_blink_half_period_ms: number;
	/** Boot messages. Phase 5 lasts as long as these messages: typing time plus hold time of each. */
	boot_messages: IntroSettingsBootMessagesItem[];
	/** Phase 6 duration. Digit grid while the number is traced. */
	phase6_duration_ms: number;
	/** Phase 6 cuts. Hard cuts to closer framings, as offsets from the start of phase 6, in increasing order. */
	phase6_cuts: IntroSettingsPhase6CutsItem[];
	/** First digit locks at. Offset from the start of phase 6. */
	phase6_first_lock_ms: number;
	/** Last digit locks at. Offset from the start of phase 6. */
	phase6_last_lock_ms: number;
	/** Phase 7 duration. Extreme close-up on the dive digit. */
	phase7_duration_ms: number;
	/** Phase 8 duration. Dive into the digit. */
	phase8_duration_ms: number;
	/** Tunnel peak at. Offset from the start of phase 8 of the brightness peak. */
	phase8_peak_ms: number;
	/** Phase 9 duration. Black. */
	phase9_duration_ms: number;
	/** Phase 10 duration. Point of light, bloom and terminal fade-in. */
	phase10_duration_ms: number;
	/** Terminal fades in from. Offset from the start of phase 10. */
	phase10_terminal_fade_start_ms: number;
}

export interface IntroSettingsBootMessagesItem {
	/** Text */
	text: string;
	/** Interval per character (ms) */
	char_interval_ms: number;
	/** Hold (ms) */
	hold_ms: number;
}

export interface IntroSettingsPhase6CutsItem {
	/** Offset (ms) */
	offset_ms: number;
}

/** Legal notice, privacy policy and terms of use, shown on /legal. */
export interface LegalSection {
	/** ID */
	id: number;
	/** Order */
	sort: number | null;
	/** Title */
	title: string;
	/** Slug. Anchor of the section on /legal, for example privacy-policy. */
	slug: string;
	/** Body. Markdown: paragraphs, headings, lists, links, emphasis and inline code. */
	body: string;
}

/** Pages of the website: menu and search engine metadata. */
export interface Page {
	/** ID */
	id: number;
	/** Order */
	sort: number | null;
	/** Route. Path of the page, for example /skills. The home page is /. */
	route: string;
	/** Command. Menu button and typed command, for example skills. */
	command_label: string;
	/** Show in menu */
	show_in_menu: boolean;
	/** SEO title. Browser tab and search result title (70 characters max). */
	seo_title: string;
	/** SEO description. Search result and share description (160 characters max). */
	seo_description: string;
	/** Share image. Optional. Replaces the default share image for this page. JPEG, PNG or WebP, 5 MB max. */
	share_image: string | DirectusFile<ContentSchema> | null;
}

/** Who you are: name, title, expertise and contact details. */
export interface Profile {
	/** ID */
	id: number;
	/** Full name. Shown on the home page and in the intro (in capitals, on a single line). Beyond 17 characters, spaces included, the letters of the intro become too small on the smallest phones: then enter a shorter title in Intro, Title field. */
	full_name: string;
	/** Job title. Shown under your name. */
	job_title: string;
	/** Areas of expertise. One entry per area, in display order. Drag to reorder. */
	expertise: ProfileExpertiseItem[];
	/** Phone. International E.164 format, for example +33183644580. Used for the intro’s traced number. */
	phone: string;
	/** Email */
	email: string;
}

export interface ProfileExpertiseItem {
	/** Label */
	label: string;
}

/** Projects listed on /projects, each with its own page. */
export interface Project {
	/** ID */
	id: number;
	/** Order */
	sort: number | null;
	/** Title */
	title: string;
	/** Slug. Last part of the page URL, after /projects/ (for example suretbon for /projects/suretbon). */
	slug: string;
	/** Description. Markdown: paragraphs, headings, lists, links, emphasis and inline code. */
	description: string;
	/** Website */
	website_url: string | null;
	/** GitHub */
	github_url: string | null;
	/** ASCII logo. Monospace art; spaces are kept exactly. */
	ascii_logo: string | null;
	/** SEO title */
	seo_title: string;
	/** SEO description */
	seo_description: string;
}

/** SEO defaults, tracking, security and interface texts. */
export interface SiteSettings {
	/** ID */
	id: number;
	/** Site name. Used for social cards and structured data. */
	site_name: string;
	/** Default title. Title of pages without their own SEO title (70 characters max). */
	default_title: string;
	/** Default description. Shown by search engines and social networks (160 characters max). */
	default_description: string;
	/** Default share image. JPEG, PNG or WebP, 5 MB max. Cropped to 1200 × 630. */
	default_share_image: string | DirectusFile<ContentSchema> | null;
	/** X creator handle */
	x_creator: string;
	/** Google Tag Manager container ID. Leave empty to load neither Google Tag Manager nor Cookiebot. The site loads Tag Manager before the visitor decides, with the four Consent Mode v2 types denied by default, and Tag Manager fires a tag whatever the visitor's choice unless the tag requires additional consent. So set up every tag of the container: in Advanced Settings, Consent Settings, choose Require additional consent for tag to fire, with analytics_storage for a statistics tag (Google tag, Google Analytics 4 events) and ad_storage, ad_user_data and ad_personalization for a marketing tag; then fire the tag on a Custom Event trigger with the event name cookie_consent_update, which Cookiebot sends once the visitor has decided, instead of All Pages. The site changes pages without reloading them: give the Google tag the firing option Once per page, and a tag that must fire on every page the firing option Once per event and a History Change trigger as well. Do not add a Cookiebot template to the container: the site already loads Cookiebot. Details and checks: DEPLOYMENT.md, steps 4 and 7. */
	gtm_container_id: string | null;
	/** Cookiebot domain group ID. Leave empty to load neither Cookiebot nor Google Tag Manager. */
	cookiebot_id: string | null;
	/** Additional allowed origins. One HTTPS origin per line, added to the Content-Security-Policy for the tags you configure in Google Tag Manager. */
	csp_extra_origins: string | null;
	/** Connect button. Label of the button that starts the intro, on the black screen shown before the first page, after the blinking cursor (30 characters max, so that it shows on one line on the smallest phones). */
	ui_gate_connect: string;
	/** Skip intro button */
	ui_skip_intro: string;
	/** Skip link. Link that lets keyboard users jump to the content. */
	ui_skip_link: string;
	/** Screen change announcement. Read by screen readers when the screen changes: {position} becomes the number of the screen shown, {count} the number of screens. */
	ui_screen_announcement: string;
	/** Previous screen */
	ui_previous: string;
	/** Next screen */
	ui_next: string;
	/** Sound toggle */
	ui_sound: string;
	/** Replay */
	ui_replay: string;
	/** Sound on. Shown after the sound toggle’s label, and printed by the sound command, while sound is on. */
	ui_sound_on: string;
	/** Sound off. Shown after the sound toggle’s label, and printed by the sound command, while sound is off. */
	ui_sound_off: string;
	/** Legal link */
	ui_legal: string;
	/** Cookie settings link */
	ui_cookie_settings: string;
	/** Intro unavailable message. Printed by the replay command when the intro settings cannot make an intro. */
	ui_replay_unavailable: string;
	/** End of an ongoing education entry. Shown in place of the end month of an education entry that has none. */
	ui_ongoing: string;
	/** Command line placeholder. Shown in the empty command field, and read as its name by screen readers (24 characters max, so that it shows whole on the smallest phones). */
	ui_command_placeholder: string;
	/** Help button. Label of the button beside the command line, which runs the help command. */
	ui_help: string;
	/** Command help. Output of the help command: one line per built-in command. */
	ui_command_help: SiteSettingsUiCommandHelpItem[];
	/** Command not found message. Answer to an unknown command, also used on the 404 page. */
	ui_not_found: string;
	/** Suggestions heading */
	ui_suggestions: string;
}

export interface SiteSettingsUiCommandHelpItem {
	/** Command */
	command: 'help' | 'ls' | 'cd' | 'cat' | 'whoami' | 'contact' | 'legal' | 'clear' | 'replay' | 'sound';
	/** Description */
	description: string;
}

/** Groups shown on /skills, each with its category and its Matrix alias. */
export interface SkillGroup {
	/** ID */
	id: number;
	/** Order */
	sort: number | null;
	/** Category. Real category name, shown first. */
	category: string;
	/** Matrix alias. Secondary tag shown after the category. */
	matrix_alias: string;
	/** Skills. Skills of this group, in display order. */
	skills: (number | Skill)[];
}

/** Skills, each in a group. */
export interface Skill {
	/** ID */
	id: number;
	/** Order */
	sort: number | null;
	/** Name */
	name: string;
	/** Group */
	skill_group: number | SkillGroup;
}

/** Schema of the content collections, in the shape `@directus/sdk` expects. */
export interface ContentSchema {
	contact_links: ContactLink[];
	education: Education[];
	intro_settings: IntroSettings;
	legal_sections: LegalSection[];
	pages: Page[];
	profile: Profile;
	projects: Project[];
	site_settings: SiteSettings;
	skill_groups: SkillGroup[];
	skills: Skill[];
}

/** Singleton collections of the content model. */
export const SINGLETON_COLLECTIONS = ['intro_settings', 'profile', 'site_settings'] as const;

/** Collections of the content model that hold several items. */
export const LIST_COLLECTIONS = ['contact_links', 'education', 'legal_sections', 'pages', 'projects', 'skill_groups', 'skills'] as const;

export type SingletonCollection = (typeof SINGLETON_COLLECTIONS)[number];
export type ListCollection = (typeof LIST_COLLECTIONS)[number];
export type ContentCollection = SingletonCollection | ListCollection;
