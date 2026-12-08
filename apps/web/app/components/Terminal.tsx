/**
 * Terminal window of every page: skip link, prompt line with the command
 * that opened the page, output, menu and status bar.
 *
 * The output is a sequence of blocks. Every element marked `data-block` is
 * one block: blocks never nest, and a heading (`data-keep-with-next`) belongs
 * with the block that follows it. The interactive terminal splits the output
 * into screen-sized pages along these blocks.
 */

import type { ReactNode } from 'react';
import { useLocation } from 'react-router';
import type { InterfaceLabels, PageEntry, TrackingIds } from '../lib/content.ts';
import { Menu } from './Menu.tsx';
import { StatusBar } from './StatusBar.tsx';

/** Prompt of the terminal: user, host and working directory. */
export const PROMPT = 'jonathan@about:~$';

/** Skip link text when `site_settings` cannot be read. */
const FALLBACK_SKIP_LINK = 'Skip to content';

export interface TerminalChrome {
	readonly labels: InterfaceLabels;
	readonly pages: readonly PageEntry[];
	readonly tracking: TrackingIds | null;
}

export function PromptLine({ command }: { readonly command: string }): ReactNode {
	return (
		<p className="prompt" data-block="prompt">
			<span className="prompt-path">{PROMPT}</span>
			{command === '' ? null : <span className="prompt-command"> {command}</span>}
		</p>
	);
}

export function TerminalPage({
	chrome,
	command,
	children,
}: {
	/** Labels and menu from Directus, `null` when content is unavailable. */
	readonly chrome: TerminalChrome | null;
	readonly command: string;
	readonly children: ReactNode;
}): ReactNode {
	const location = useLocation();
	return (
		<div className="terminal">
			<a className="skip-link" href="#content">
				{chrome === null || chrome.labels.skipLink === ''
					? FALLBACK_SKIP_LINK
					: chrome.labels.skipLink}
			</a>
			<main id="content" className="screen" tabIndex={-1}>
				<PromptLine command={command} />
				<div className="output" data-output="">
					{children}
				</div>
				{chrome === null ? null : <Menu pages={chrome.pages} currentPath={location.pathname} />}
			</main>
			{chrome === null ? null : (
				<StatusBar
					labels={chrome.labels}
					{...(chrome.tracking === null ? {} : { cookieSettings: {} })}
				/>
			)}
		</div>
	);
}
