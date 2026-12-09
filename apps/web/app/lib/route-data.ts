/**
 * Data of a location: the layout every page shares and the result of the
 * page, as the server loads it (`app/server/route.server.ts`) and the client
 * renders it.
 *
 * The first document embeds the data of its location, with the state of the
 * document request, in a JSON data block (`<script type="application/json">`,
 * see `serialiseDocumentPayload`). Client-side navigation reads the data of
 * the next location from `GET /_data/<path>?<search>`, which answers the
 * same JSON and the same status as the document would.
 */

import type { IntroContent } from '@jonathan-about/intro';
import type { TerminalChrome, TerminalCommands } from '../components/Terminal.tsx';
import type {
	ContactLinkContent,
	EducationContent,
	LegalSectionContent,
	ProfileContent,
	ProjectContent,
	SkillGroupContent,
} from './content.ts';
import type { NotFoundPayload, UnavailablePayload } from './errors.ts';
import { type PageSeo, serialiseJsonForScript } from './seo.ts';

/** Content every page shares: labels, menu, tracking IDs, commands and intro. */
export interface LayoutData {
	readonly chrome: TerminalChrome;
	readonly commands: TerminalCommands;
	readonly intro: IntroContent | null;
	readonly siteName: string;
}

interface PageBaseData {
	/** Command label of the page, its `<h1>`. */
	readonly title: string;
	/** Command shown on the prompt line. */
	readonly command: string;
	readonly seo: PageSeo;
}

export interface HomePageData extends PageBaseData {
	readonly route: 'home';
	readonly profile: ProfileContent;
	/** JSON-LD `Person` and `WebSite` of the site. */
	readonly structuredData: Readonly<Record<string, unknown>>;
}

export interface SkillsPageData extends PageBaseData {
	readonly route: 'skills';
	readonly groups: readonly SkillGroupContent[];
}

export interface ProjectsPageData extends PageBaseData {
	readonly route: 'projects';
	readonly projects: readonly ProjectContent[];
}

export interface ProjectPageData {
	readonly route: 'project';
	readonly command: string;
	readonly project: ProjectContent;
	readonly seo: PageSeo;
}

export interface EducationPageData extends PageBaseData {
	readonly route: 'education';
	readonly entries: readonly EducationContent[];
	/** Shown in place of the end month of an ongoing entry (`ui_ongoing`). */
	readonly ongoing: string;
}

export interface ContactPageData extends PageBaseData {
	readonly route: 'contact';
	readonly links: readonly ContactLinkContent[];
}

export interface LegalPageData extends PageBaseData {
	readonly route: 'legal';
	readonly sections: readonly LegalSectionContent[];
}

export type PageData =
	| HomePageData
	| SkillsPageData
	| ProjectsPageData
	| ProjectPageData
	| EducationPageData
	| ContactPageData
	| LegalPageData;

export interface PageContent {
	readonly kind: 'page';
	readonly data: PageData;
}

/** An unexpected error while loading or rendering the page. */
export interface ErrorPayload {
	readonly kind: 'error';
}

/** What the page shows: its content, or the 404, 503 or 500 output. */
export type PageResult = PageContent | NotFoundPayload | UnavailablePayload | ErrorPayload;

export interface RouteData {
	/** `null` when the layout content cannot be read. */
	readonly layout: LayoutData | null;
	readonly page: PageResult;
}

/** State of the document request, fixed for the life of the document. */
export interface DocumentState {
	/** The server rendered the gate (first visit of the browser session). */
	readonly showGate: boolean;
	/** The request carries a valid preview cookie. */
	readonly preview: boolean;
	/** Origin of the Directus Studio that may frame the website in preview mode. */
	readonly visualEditorOrigin: string | null;
	/**
	 * Paths of the intro engine's module scripts, which the gate preloads at
	 * low priority once it is interactive; empty without the gate.
	 */
	readonly introModules: readonly string[];
}

export interface DocumentPayload {
	readonly document: DocumentState;
	readonly data: RouteData;
}

/** `id` of the JSON data block that holds the `DocumentPayload`. */
export const DOCUMENT_PAYLOAD_ID = 'ja-route-data';

/** Path prefix of the JSON data endpoint. */
export const DATA_PATH_PREFIX = '/_data';

/** HTTP status of a page result. */
export function statusOf(page: PageResult): number {
	switch (page.kind) {
		case 'page':
			return 200;
		case 'not-found':
			return 404;
		case 'unavailable':
			return 503;
		case 'error':
			return 500;
	}
}

/**
 * Key of the data of a location: the path and the search parameters without
 * `page`, sorted. `?page=n` only selects a screen (`app/lib/screens.ts`), so
 * locations that differ only by it share their data.
 */
export function dataKey(location: { readonly pathname: string; readonly search: string }): string {
	const parameters = new URLSearchParams(location.search);
	parameters.delete('page');
	parameters.sort();
	const search = parameters.toString();
	return search === '' ? location.pathname : `${location.pathname}?${search}`;
}

/** URL of the data endpoint for a data key. */
export function dataUrl(key: string): string {
	return `${DATA_PATH_PREFIX}${key}`;
}

/**
 * Serialises the payload for its JSON data block. `<`, `>`, `&` and the line
 * separators are escaped, so content can never close the element.
 */
export function serialiseDocumentPayload(payload: DocumentPayload): string {
	return serialiseJsonForScript(payload);
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const PAGE_KINDS: ReadonlySet<unknown> = new Set(['page', 'not-found', 'unavailable', 'error']);

/** Whether `value` has the shape of `RouteData`: a layout or `null`, and a page result. */
export function isRouteData(value: unknown): value is RouteData {
	return (
		isRecord(value) &&
		(value.layout === null || isRecord(value.layout)) &&
		isRecord(value.page) &&
		PAGE_KINDS.has(value.page.kind)
	);
}

function isStringList(value: unknown): value is readonly string[] {
	return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isDocumentState(value: unknown): value is DocumentState {
	return (
		isRecord(value) &&
		typeof value.showGate === 'boolean' &&
		typeof value.preview === 'boolean' &&
		(value.visualEditorOrigin === null || typeof value.visualEditorOrigin === 'string') &&
		isStringList(value.introModules)
	);
}

/** Parses the text of the JSON data block; `null` when it is not a `DocumentPayload`. */
export function parseDocumentPayload(text: string): DocumentPayload | null {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		return null;
	}
	if (!isRecord(value) || !isDocumentState(value.document) || !isRouteData(value.data)) {
		return null;
	}
	return { document: value.document, data: value.data };
}
