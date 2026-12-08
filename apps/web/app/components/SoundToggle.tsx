/**
 * Sound toggle: a button whose pressed state is the visitor's choice. The
 * label from `site_settings` is its accessible name; the visible `on` or
 * `off` after it repeats the pressed state for sighted visitors.
 */

import type { ReactNode } from 'react';
import { BracketLabel } from './Menu.tsx';

export function SoundToggle({
	label,
	enabled,
	onToggle,
}: {
	readonly label: string;
	readonly enabled: boolean;
	readonly onToggle: () => void;
}): ReactNode {
	return (
		<button
			type="button"
			className="button"
			data-action="sound"
			aria-pressed={enabled}
			onClick={onToggle}
		>
			<BracketLabel>
				{label}
				<span aria-hidden="true">: {enabled ? 'on' : 'off'}</span>
			</BracketLabel>
		</button>
	);
}
