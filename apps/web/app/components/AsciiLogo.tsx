/**
 * ASCII logo of a project, drawn in the terminal face.
 *
 * The art is decorative text: it is hidden from assistive technologies and
 * the project's name is its text alternative. Its width in columns is passed
 * to the stylesheet, which shrinks the font size when the art would be wider
 * than the screen, so the page never scrolls horizontally.
 */

import type { ReactNode } from 'react';
import type { EditAttributes } from '../lib/editable.tsx';

/** Lines of the art with line endings normalised and blank lines around it removed. */
export function asciiLines(art: string): string[] {
	const lines = art.replace(/\r\n?/g, '\n').split('\n');
	while (lines.length > 0 && (lines[0] ?? '').trim() === '') {
		lines.shift();
	}
	while (lines.length > 0 && (lines.at(-1) ?? '').trim() === '') {
		lines.pop();
	}
	return lines.map((line) => line.replace(/\s+$/, ''));
}

/** Width of the art in columns: the length of its longest line. */
export function asciiColumns(lines: readonly string[]): number {
	return Math.max(1, ...lines.map((line) => Array.from(line).length));
}

export function AsciiLogo({
	art,
	label,
	editAttributes,
}: {
	readonly art: string;
	readonly label: string;
	readonly editAttributes?: EditAttributes;
}): ReactNode {
	const lines = asciiLines(art);
	if (lines.length === 0) {
		return null;
	}
	return (
		<div
			className="ascii-logo"
			role="img"
			aria-label={label}
			data-block="ascii-logo"
			{...editAttributes}
		>
			<pre aria-hidden="true" style={{ '--ascii-columns': asciiColumns(lines) }}>
				{lines.join('\n')}
			</pre>
		</div>
	);
}
