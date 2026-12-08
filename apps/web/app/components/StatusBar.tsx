/**
 * Status bar of the terminal: page position with the previous and next
 * buttons, the sound and replay buttons, the legal link and, when tracking
 * is configured, the cookie settings button. Labels come from
 * `site_settings`.
 *
 * Every button takes its handler as a prop and stays disabled without one:
 * the server renders the bar with one page and no handler, and the
 * interactive terminal passes handlers once it runs in the browser.
 */

import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { InterfaceLabels } from '../lib/content.ts';
import { BracketLabel } from './Menu.tsx';

export interface PagerState {
	/** Position of the visible page, from 1. */
	readonly position: number;
	readonly count: number;
	readonly onPrevious?: () => void;
	readonly onNext?: () => void;
}

export interface StatusBarProps {
	readonly labels: InterfaceLabels;
	readonly pager?: PagerState;
	readonly sound?: { readonly on: boolean; readonly onToggle?: () => void };
	readonly onReplay?: () => void;
	/** Present when Google Tag Manager and Cookiebot are configured. */
	readonly cookieSettings?: { readonly onOpen?: () => void };
}

function StatusButton({
	action,
	onClick,
	pressed,
	children,
}: {
	readonly action: string;
	readonly onClick: (() => void) | undefined;
	readonly pressed?: boolean;
	readonly children: ReactNode;
}): ReactNode {
	return (
		<button
			type="button"
			className="button"
			data-action={action}
			disabled={onClick === undefined}
			aria-pressed={pressed}
			onClick={onClick}
		>
			<BracketLabel>{children}</BracketLabel>
		</button>
	);
}

export function StatusBar({
	labels,
	pager = { position: 1, count: 1 },
	sound = { on: false },
	onReplay,
	cookieSettings,
}: StatusBarProps): ReactNode {
	const atFirst = pager.position <= 1;
	const atLast = pager.position >= pager.count;
	return (
		<footer className="status-bar">
			<div className="status-group" data-status="pager">
				<StatusButton action="previous" onClick={atFirst ? undefined : pager.onPrevious}>
					{labels.previous}
				</StatusButton>
				<span className="status-position" data-pager-position="">
					{pager.position}/{pager.count}
				</span>
				<StatusButton action="next" onClick={atLast ? undefined : pager.onNext}>
					{labels.next}
				</StatusButton>
			</div>
			<div className="status-group" data-status="actions">
				<StatusButton action="sound" onClick={sound.onToggle} pressed={sound.on}>
					{labels.sound}
				</StatusButton>
				<StatusButton action="replay" onClick={onReplay}>
					{labels.replay}
				</StatusButton>
				<Link className="button" to="/legal">
					<BracketLabel>{labels.legal}</BracketLabel>
				</Link>
				{cookieSettings === undefined ? null : (
					<StatusButton action="cookie-settings" onClick={cookieSettings.onOpen}>
						{labels.cookieSettings}
					</StatusButton>
				)}
			</div>
		</footer>
	);
}
