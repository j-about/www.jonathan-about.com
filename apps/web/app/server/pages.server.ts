/**
 * Helpers of the page loaders: content reads that turn unavailable content
 * into a 503 response, the 404 "command not found" response with its
 * suggestions, and the metadata of each page.
 */

import { data, type RouterContextProvider } from 'react-router';
import {
	type RequestState,
	requestStateContext,
	type ServerServices,
	servicesContext,
} from '../context.ts';
import type { LayoutContent, PageEntry } from '../lib/content.ts';
import type { NotFoundPayload, UnavailablePayload } from '../lib/errors.ts';
import {
	type PageRoute,
	pageCommand,
	projectCommand,
	projectPath,
	unknownCommand,
} from '../lib/routes.ts';
import type { PageSeo } from '../lib/seo.ts';
import { type CommandSuggestion, suggestCommands } from '../lib/suggestions.ts';
import { ContentUnavailableError } from './errors.server.ts';
import { pageSeo } from './seo.server.ts';

export interface RequestScope {
	readonly services: ServerServices;
	readonly state: RequestState;
}

export function requestScope(context: Readonly<RouterContextProvider>): RequestScope {
	return { services: context.get(servicesContext), state: context.get(requestStateContext) };
}

/** Awaits a content read; unavailable content becomes a 503 error response. */
export async function readContent<T>(read: Promise<T>): Promise<T> {
	try {
		return await read;
	} catch (error) {
		if (error instanceof ContentUnavailableError) {
			const payload: UnavailablePayload = { kind: 'unavailable' };
			throw data(payload, { status: 503 });
		}
		throw error;
	}
}

function pageSuggestion(page: PageEntry): CommandSuggestion & { readonly name: string } {
	return { name: page.command, command: pageCommand(page.command), path: page.route };
}

/**
 * Throws the 404 response of `pathname`: the path as the typed command and
 * the closest commands (pages, then projects when they can be read), or the
 * menu when none is close.
 */
export async function throwNotFound(scope: RequestScope, pathname: string): Promise<never> {
	const layout = await readContent(scope.state.content.layout());
	let projects: readonly { readonly slug: string }[] = [];
	try {
		projects = await scope.state.content.projects();
	} catch (error) {
		if (!(error instanceof ContentUnavailableError)) {
			throw error;
		}
	}
	const command = unknownCommand(pathname);
	const candidates = [
		...layout.pages.filter((page) => page.command !== '').map(pageSuggestion),
		...projects.map((project) => ({
			name: project.slug,
			command: projectCommand(project.slug),
			path: projectPath(project.slug),
		})),
	];
	const fallback = layout.pages
		.filter((page) => page.showInMenu && page.command !== '')
		.map((page) => ({ command: pageCommand(page.command), path: page.route }));
	const payload: NotFoundPayload = {
		kind: 'not-found',
		command,
		suggestions: suggestCommands(command, candidates, fallback),
	};
	throw data(payload, { status: 404 });
}

export interface PageBase {
	/** Command label of the page, its `<h1>`. */
	readonly title: string;
	/** Command shown on the prompt line. */
	readonly command: string;
	readonly seo: PageSeo;
}

/**
 * Title, command and metadata of a page of `PAGE_ROUTES`. A page whose row
 * is missing from `pages` does not exist: the request gets the 404 response.
 */
export async function pageBase(
	scope: RequestScope,
	route: PageRoute,
	layout: LayoutContent,
): Promise<PageBase> {
	const page = layout.pages.find((entry) => entry.route === route);
	if (page === undefined) {
		return throwNotFound(scope, route);
	}
	return {
		title: page.command,
		command: pageCommand(page.command),
		seo: pageSeo(
			{ siteUrl: scope.services.environment.siteUrl, layout, preview: scope.state.preview },
			route,
		),
	};
}
