/**
 * Sound toggle: a button whose pressed state is the visitor's choice. The
 * label from `site_settings` (`ui_sound`) is its accessible name; the visible
 * state after it (`ui_sound_on` or `ui_sound_off`) repeats the pressed state
 * for sighted visitors.
 */

import type { ReactNode } from 'react';
import type { InterfaceLabels } from '../lib/content.ts';
import { BracketLabel } from './Menu.tsx';

/** The toggle's label and the two states shown after it. */
export type SoundToggleLabels = Pick<InterfaceLabels, 'sound' | 'soundOn' | 'soundOff'>;

export function SoundToggle({
	labels,
	enabled,
	onToggle,
}: {
	readonly labels: SoundToggleLabels;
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
				{labels.sound}
				<span aria-hidden="true">: {enabled ? labels.soundOn : labels.soundOff}</span>
			</BracketLabel>
		</button>
	);
}
