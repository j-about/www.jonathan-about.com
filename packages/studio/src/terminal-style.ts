/**
 * Look of the website's terminal for the previews of the Studio extensions:
 * colours, face, size and phosphor glow, as CSS custom properties that the
 * preview styles read.
 */
import { terminalFont } from '@jonathan-about/fonts';
import { TERMINAL_COLOURS, TERMINAL_FONT_SIZE_PX } from '@jonathan-about/shared/terminal';

/** Radius of the phosphor glow around terminal text, in em. */
export const TERMINAL_GLOW_RADIUS_EM = 0.3;

export type TerminalStyle = Readonly<Record<`--ja-terminal-${string}`, string>>;

/** CSS custom properties of the terminal look, to bind on the preview element. */
export function terminalStyle(): TerminalStyle {
	return {
		'--ja-terminal-background': TERMINAL_COLOURS.background,
		'--ja-terminal-text': TERMINAL_COLOURS.text,
		'--ja-terminal-glow': TERMINAL_COLOURS.glow,
		'--ja-terminal-cursor': TERMINAL_COLOURS.cursor,
		'--ja-terminal-font-family': terminalFont.stack,
		'--ja-terminal-font-size': `${TERMINAL_FONT_SIZE_PX}px`,
		'--ja-terminal-text-shadow': `0 0 ${TERMINAL_GLOW_RADIUS_EM}em ${TERMINAL_COLOURS.glow}`,
	};
}
