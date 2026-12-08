/**
 * Paths of the website and the terminal commands that lead to them.
 */

/** Pages the website renders; rows of `pages` with another route are ignored. */
export const PAGE_ROUTES = [
	'/',
	'/skills',
	'/projects',
	'/education',
	'/contact',
	'/legal',
] as const;

export type PageRoute = (typeof PAGE_ROUTES)[number];

export function isPageRoute(route: string): route is PageRoute {
	return PAGE_ROUTES.some((candidate) => candidate === route);
}

/** Path of a project page. */
export function projectPath(slug: string): string {
	return `/projects/${slug}`;
}

/** Path of a file served by the media proxy. */
export function mediaPath(file: { readonly id: string; readonly version: string }): string {
	return `/media/${file.id}/${file.version}`;
}

/** Built-in commands of the terminal, as `ui_command_help` lists them. */
export const BUILT_IN_COMMANDS = [
	'help',
	'ls',
	'cd',
	'cat',
	'whoami',
	'contact',
	'legal',
	'clear',
	'replay',
	'sound',
] as const;

export type BuiltInCommand = (typeof BUILT_IN_COMMANDS)[number];

export function isBuiltInCommand(value: string): value is BuiltInCommand {
	return BUILT_IN_COMMANDS.some((command) => command === value);
}

/**
 * Command typed at the prompt to open a page: the page's command label when it
 * is a built-in command (`whoami`, `contact`, `legal`), `cd <label>` otherwise.
 */
export function pageCommand(commandLabel: string): string {
	return isBuiltInCommand(commandLabel) ? commandLabel : `cd ${commandLabel}`;
}

/** Command typed at the prompt to open a project. */
export function projectCommand(slug: string): string {
	return `cat ${slug}`;
}

/** Command shown for a path that matches no page: the path without its leading slash. */
export function unknownCommand(pathname: string): string {
	let decoded: string;
	try {
		decoded = decodeURIComponent(pathname);
	} catch {
		decoded = pathname;
	}
	return decoded.replace(/^\/+/, '').replace(/\/+$/, '');
}
