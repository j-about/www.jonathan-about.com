/**
 * ASCII logo of a project, drawn in the terminal face.
 *
 * The art is decorative text: it is hidden from assistive technologies and
 * the project's name is its text alternative. It is drawn as `drawnArt`
 * gives it, without the whitespace at line ends and the blank lines around
 * it, which the Studio's counters leave out too. Its width in columns (a tab
 * reaches the next tab stop) and its height in rows are passed to the
 * stylesheet, which shrinks the font size when the art would be wider than
 * the output or taller than a screen with its heading, so the page never
 * scrolls horizontally and the logo fits one screen. The client corrects the
 * size for user styles (`app/lib/art-fit.ts`); where nothing corrects it, the
 * box, the named image, scrolls the art. The box is rendered in the Tab order
 * so that the keyboard can scroll it there in every browser; the client keeps
 * it there only while it scrolls. The column a tab character reaches and the
 * row height are those of the Studio's preview
 * (`@jonathan-about/shared/terminal`).
 */

import {
	ASCII_ART_LINE_HEIGHT,
	artColumns,
	drawnArt,
	TAB_SIZE,
} from '@jonathan-about/shared/terminal';
import type { ReactNode } from 'react';
import { ASCII_ART_BLOCK } from '../lib/art-fit.ts';
import type { EditAttributes } from '../lib/editable.tsx';

export function AsciiLogo({
	art,
	label,
	editAttributes,
}: {
	readonly art: string;
	readonly label: string;
	readonly editAttributes?: EditAttributes;
}): ReactNode {
	const { lines } = drawnArt(art);
	if (lines.length === 0) {
		return null;
	}
	return (
		<div
			className="ascii-logo"
			role="img"
			aria-label={label}
			// biome-ignore lint/a11y/noNoninteractiveTabindex: the box scrolls the art where nothing fits it, and WebKit lets the keyboard scroll only a box that takes focus.
			tabIndex={0}
			data-block={ASCII_ART_BLOCK}
			{...editAttributes}
		>
			<pre
				aria-hidden="true"
				style={{
					'--ascii-columns': artColumns(lines),
					'--ascii-rows': lines.length,
					'--ascii-line-height': ASCII_ART_LINE_HEIGHT,
					tabSize: TAB_SIZE,
				}}
			>
				{lines.join('\n')}
			</pre>
		</div>
	);
}
