/**
 * The gate and the layer of the intro, over the terminal.
 *
 * The gate is a black screen with a blinking block cursor, the connect button
 * (`[ Click to connect ]`, also Enter) and, from the first frame of the gate to
 * the last frame of the intro, `Skip intro` (also Escape) and the sound toggle.
 * The intro engine renders into the stage, an empty element behind these
 * controls, hidden from assistive technologies: what it draws is decorative.
 * The connect button has focus from the first frame of the gate: `autofocus`
 * gives it focus, and the inline script of `<head>` does where browsers skip
 * `autofocus`, at an address whose fragment names an element, unless the
 * visitor has moved focus before then with Tab or a pointer press
 * (`GATE_SCRIPT`). Where the browser clears focus as it scrolls to that
 * element, the start script gives it back after the load event to the element
 * that had it, the button or the one the visitor moved focus to
 * (`START_SCRIPT`). When the intro starts, the connect button goes and focus
 * moves to `Skip intro`, unless it is already on one of the gate's controls.
 *
 * The server renders the gate for a first visit; an inline style rule
 * (`GATE_STYLE`), then the stylesheet, show it only while `<html>` carries
 * `data-gate`, which the inline script of `<head>` sets before first paint.
 * When the application cannot start before it has taken the gate over, the
 * inline script removes the attribute itself, for the connect or skip
 * recorded before or for the next one; until then the gate keeps its look
 * (`app/lib/gate.ts`). Without JavaScript the gate stays hidden and the page
 * shows as it is.
 */

import { type ReactNode, type RefObject, useLayoutEffect, useRef } from 'react';
import type { InterfaceLabels } from '../lib/content.ts';
import type { Overlay } from '../lib/experience.tsx';
import { GATE_CLASS, gateSoundAction } from '../lib/gate.ts';
import { BracketLabel } from './Menu.tsx';
import { SoundToggle } from './SoundToggle.tsx';

export function Gate({
	name,
	labels,
	overlay,
	stageRef,
	soundEnabled,
	onConnect,
	onSkip,
	onSoundToggle,
}: {
	readonly name: string;
	readonly labels: InterfaceLabels;
	readonly overlay: Exclude<Overlay, 'none'>;
	readonly stageRef: RefObject<HTMLDivElement | null>;
	readonly soundEnabled: boolean;
	readonly onConnect: () => void;
	readonly onSkip: () => void;
	readonly onSoundToggle: () => void;
}): ReactNode {
	const gateRef = useRef<HTMLElement>(null);
	const skipRef = useRef<HTMLButtonElement>(null);

	useLayoutEffect(() => {
		if (overlay === 'intro' && !gateRef.current?.contains(document.activeElement)) {
			skipRef.current?.focus({ preventScroll: true });
		}
	}, [overlay]);

	return (
		<section ref={gateRef} className={GATE_CLASS} aria-label={name} data-overlay={overlay}>
			<div className="gate-stage" ref={stageRef} aria-hidden="true" />
			{overlay === 'gate' ? (
				<div className="gate-connect">
					<span className="gate-cursor" aria-hidden="true" />
					<button
						type="button"
						className="button gate-connect-button"
						// biome-ignore lint/a11y/noAutofocus: the gate is the only content on screen; focusing its first control lets Enter connect.
						autoFocus
						data-gate-action="connect"
						onClick={onConnect}
					>
						<BracketLabel>{labels.gateConnect}</BracketLabel>
					</button>
				</div>
			) : null}
			<div className="gate-controls">
				<button
					ref={skipRef}
					type="button"
					className="button gate-skip"
					data-gate-action="skip"
					onClick={onSkip}
				>
					{labels.skipIntro}
				</button>
				<SoundToggle
					labels={labels}
					enabled={soundEnabled}
					onToggle={onSoundToggle}
					gateAction={gateSoundAction(soundEnabled)}
				/>
			</div>
		</section>
	);
}
