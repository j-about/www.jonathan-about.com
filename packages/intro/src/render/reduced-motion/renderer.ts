/**
 * Still version for visitors who prefer reduced motion: plain DOM text in
 * the terminal face, the name centred, then the boot messages at the cursor
 * position, one line each. Nothing moves, blinks or fades; the content only
 * changes at the times of the still schedule.
 *
 * The name is one line at the spacing of the face. When user styles space
 * its letters and words further (WCAG text spacing) and the line no longer
 * fits the width, it wraps: each word is an inline block, so lines break
 * between words first, and inside a word wider than the screen, between its
 * letters.
 */
import { advanceEm, terminalFont } from '@jonathan-about/fonts';
import { cssRgb, paletteRgb } from '../../colors.ts';
import {
	type ResolvedContent,
	TITLE_LETTER_GAP_CELLS,
	TITLE_WORD_GAP_CELLS,
	titleCells,
} from '../../content.ts';
import { CURSOR_LEFT, CURSOR_TOP, TITLE_MAX_WIDTH } from '../../layout.ts';
import type { ReducedMotionState } from '../../sequencer/reduced-motion.ts';

/** Font size of the name when it fits: 3.4 % of the screen width, from 16 to 40 CSS px. */
const STILL_TITLE_FONT_SIZE = 'clamp(16px, 3.4vw, 40px)';

/** Empty cells between two words of the name. */
const WORD_GAP = ' '.repeat(TITLE_WORD_GAP_CELLS);

/** A word of the name with one empty cell between its letters, in a monospace face. */
export function spacedWord(word: string): string {
	return Array.from(word).join(' '.repeat(TITLE_LETTER_GAP_CELLS));
}

/** The name with one empty cell between letters and three between words, in a monospace face. */
export function spacedTitle(words: readonly string[]): string {
	return words.map(spacedWord).join(WORD_GAP);
}

/**
 * Font size of the name on its single line: the usual size, or smaller when
 * the line would take more than `TITLE_MAX_WIDTH` of the screen width.
 */
export function stillTitleFontSize(words: readonly string[]): string {
	const cellCount = Math.max(1, titleCells(words).cellCount);
	const fittingVw = (TITLE_MAX_WIDTH * 100) / (cellCount * advanceEm(terminalFont.metrics));
	return `min(${STILL_TITLE_FONT_SIZE}, ${Math.floor(fittingVw * 10_000) / 10_000}vw)`;
}

export class ReducedMotionRenderer {
	readonly root: HTMLDivElement;
	readonly #title: HTMLDivElement;
	readonly #lines: readonly HTMLDivElement[];
	#shownTitle = true;
	#shownMessages = 0;

	constructor(doc: Document, resolved: ResolvedContent) {
		const glow = cssRgb(paletteRgb.terminalGlow);
		this.root = doc.createElement('div');
		this.root.setAttribute('aria-hidden', 'true');
		Object.assign(this.root.style, {
			position: 'absolute',
			inset: '0',
			overflow: 'hidden',
			background: '#000000',
			color: cssRgb(paletteRgb.terminalCore),
			fontFamily: terminalFont.stack,
			fontWeight: '400',
			fontSynthesis: 'none',
			textShadow: `0 0 0.25em ${glow}`,
		});

		this.#title = doc.createElement('div');
		resolved.titleWords.forEach((word, index) => {
			if (index > 0) {
				this.#title.append(WORD_GAP);
			}
			const block = doc.createElement('span');
			block.textContent = spacedWord(word);
			block.style.display = 'inline-block';
			this.#title.append(block);
		});
		Object.assign(this.#title.style, {
			position: 'absolute',
			left: '0',
			right: '0',
			top: '50%',
			transform: 'translateY(-50%)',
			textAlign: 'center',
			whiteSpace: 'pre-wrap',
			fontSize: stillTitleFontSize(resolved.titleWords),
			lineHeight: '1.6',
		});

		const block = doc.createElement('div');
		Object.assign(block.style, {
			position: 'absolute',
			left: `${CURSOR_LEFT * 100}%`,
			right: '5%',
			top: `${CURSOR_TOP * 100}%`,
			fontSize: 'clamp(14px, 4.2vh, 30px)',
			lineHeight: '1.3',
			whiteSpace: 'pre-wrap',
			overflowWrap: 'anywhere',
		});
		this.#lines = resolved.content.timing.bootMessages.map((message) => {
			const line = doc.createElement('div');
			line.textContent = message.text;
			line.style.visibility = 'hidden';
			block.append(line);
			return line;
		});
		this.root.append(this.#title, block);
	}

	/** Shows the state of the still schedule; changes the DOM only when the state changes. */
	render(state: ReducedMotionState): void {
		if (state.showTitle !== this.#shownTitle) {
			this.#shownTitle = state.showTitle;
			this.#title.style.visibility = state.showTitle ? 'visible' : 'hidden';
		}
		if (state.messagesShown !== this.#shownMessages) {
			this.#shownMessages = state.messagesShown;
			this.#lines.forEach((line, index) => {
				line.style.visibility = index < state.messagesShown ? 'visible' : 'hidden';
			});
		}
	}

	dispose(): void {
		this.root.remove();
	}
}
