/**
 * Sound toggle: a button whose pressed state is the visitor's choice. The
 * label from `site_settings` (`ui_sound`) is its accessible name; the visible
 * state after it (`ui_sound_on` or `ui_sound_off`) repeats the pressed state
 * for sighted visitors. On the gate, the toggle also names its action
 * (`gateAction`), which the inline script of `<head>` records when it is
 * clicked before the application handles the gate (`app/lib/gate.ts`).
 */

import type { ReactNode } from 'react';
import type { InterfaceLabels } from '../lib/content.ts';
import type { GateSoundAction } from '../lib/gate.ts';
import { BracketLabel } from './Menu.tsx';

/** The toggle's label and the two states shown after it. */
export type SoundToggleLabels = Pick<InterfaceLabels, 'sound' | 'soundOn' | 'soundOff'>;

export function SoundToggle({
	labels,
	enabled,
	onToggle,
	gateAction,
}: {
	readonly labels: SoundToggleLabels;
	readonly enabled: boolean;
	readonly onToggle: () => void;
	/** Action of the toggle on the gate (`gateSoundAction`). */
	readonly gateAction?: GateSoundAction;
}): ReactNode {
	return (
		<button
			type="button"
			className="button"
			data-action="sound"
			data-gate-action={gateAction}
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
