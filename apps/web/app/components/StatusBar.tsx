/**
 * Status bar of the terminal: screen position with the previous and next
 * buttons, the sound toggle, the replay button, the legal link and, when
 * tracking is configured, the cookie settings button. Labels come from
 * `site_settings`.
 *
 * A button without a handler is marked `aria-disabled` rather than disabled,
 * so that it keeps focus when it stops applying (Next on the last screen),
 * and does nothing when activated.
 */

import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { InterfaceLabels } from '../lib/content.ts';
import { BracketLabel } from './Menu.tsx';
import { SoundToggle } from './SoundToggle.tsx';

export interface PagerState {
	/** Position of the visible screen, from 1. */
	readonly position: number;
	readonly count: number;
	readonly onPrevious?: () => void;
	readonly onNext?: () => void;
}

/** Labels of the status bar. */
export type StatusBarLabels = Pick<
	InterfaceLabels,
	'previous' | 'next' | 'sound' | 'soundOn' | 'soundOff' | 'replay' | 'legal' | 'cookieSettings'
>;

export interface StatusBarProps {
	readonly labels: StatusBarLabels;
	readonly pager?: PagerState;
	/**
	 * Sound toggle and its state. The terminal passes it whenever the experience
	 * provider is mounted, which it is on the server too: the server renders the
	 * default state, which the client corrects after hydration. Without it, the
	 * button is disabled (`aria-disabled`).
	 */
	readonly sound?: { readonly on: boolean; readonly onToggle: () => void };
	readonly onReplay?: () => void;
	/** Present when Google Tag Manager and Cookiebot are configured. */
	readonly cookieSettings?: { readonly onOpen?: () => void };
}

function StatusButton({
	action,
	onClick,
	children,
}: {
	readonly action: string;
	readonly onClick: (() => void) | undefined;
	readonly children: ReactNode;
}): ReactNode {
	return (
		<button
			type="button"
			className="button"
			data-action={action}
			aria-disabled={onClick === undefined ? true : undefined}
			onClick={onClick}
		>
			<BracketLabel>{children}</BracketLabel>
		</button>
	);
}

export function StatusBar({
	labels,
	pager = { position: 1, count: 1 },
	sound,
	onReplay,
	cookieSettings,
}: StatusBarProps): ReactNode {
	const atFirst = pager.position <= 1;
	const atLast = pager.position >= pager.count;
	return (
		<div className="status-bar">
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
				{sound === undefined ? (
					<StatusButton action="sound" onClick={undefined}>
						{labels.sound}
					</StatusButton>
				) : (
					<SoundToggle labels={labels} enabled={sound.on} onToggle={sound.onToggle} />
				)}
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
		</div>
	);
}
