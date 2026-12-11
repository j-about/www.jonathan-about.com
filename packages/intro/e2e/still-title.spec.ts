/**
 * The name of the still version on the smallest supported screen, for the
 * seed title and the longest titles the Studio accepts: on one line at the
 * spacing of the face, and with every letter on the screen, in reading
 * order, when user styles apply the WCAG text spacing.
 */
import { INTRO_TITLE_MAX_CHARACTERS } from '@jonathan-about/shared/intro';
import { SMALLEST_VIEWPORT } from '@jonathan-about/shared/terminal';
import { expect, type Page, test } from '@playwright/test';
import { SEED_CONTENT } from '../src/fixtures/seed-content.ts';
import { startPausedIntro } from './support/harness.ts';

/** WCAG text-spacing overrides (success criterion 1.4.12), as a user style sheet adds them. */
const TEXT_SPACING_CSS = `* { line-height: 1.5 !important; letter-spacing: 0.12em !important;
	word-spacing: 0.16em !important; }
p { margin-bottom: 2em !important; }`;

/** Half the letters of the longest title, rounded down: the first word of a two-word title. */
const HALF = Math.floor(INTRO_TITLE_MAX_CHARACTERS / 2);

const TITLES: readonly { readonly name: string; readonly title: string }[] = [
	{ name: 'the seed title', title: SEED_CONTENT.title },
	{ name: 'the longest one-word title', title: 'W'.repeat(INTRO_TITLE_MAX_CHARACTERS) },
	{
		name: 'the longest two-word title',
		title: `${'W'.repeat(HALF)} ${'W'.repeat(INTRO_TITLE_MAX_CHARACTERS - HALF - 1)}`,
	},
];

/** Where a letter of the name is drawn, in CSS pixels from the top left of the viewport. */
interface LetterBox {
	readonly letter: string;
	readonly left: number;
	readonly right: number;
	readonly top: number;
	readonly bottom: number;
}

interface StillTitle {
	readonly visibility: string;
	readonly letters: readonly LetterBox[];
}

/** The letters of the name of the still version (the first block of its layer) and their boxes. */
function stillTitle(page: Page): Promise<StillTitle> {
	return page.evaluate(() => {
		const title = document.querySelector('#intro > div > div');
		if (title === null) {
			throw new Error('The still version shows no name.');
		}
		const letters: LetterBox[] = [];
		const walker = document.createTreeWalker(title, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
			const text = node.textContent ?? '';
			for (let index = 0; index < text.length; index += 1) {
				const letter = text.charAt(index);
				if (letter.trim() === '') {
					continue;
				}
				const range = document.createRange();
				range.setStart(node, index);
				range.setEnd(node, index + 1);
				const box = range.getBoundingClientRect();
				letters.push({
					letter,
					left: box.left,
					right: box.right,
					top: box.top,
					bottom: box.bottom,
				});
			}
		}
		return { visibility: getComputedStyle(title).visibility, letters };
	});
}

/** Number of lines the letters are drawn on. */
function lineCount(letters: readonly LetterBox[]): number {
	return new Set(letters.map((box) => Math.round(box.top))).size;
}

/** Expects every letter of `title`, in order, whole on the screen, each after the one before. */
function expectWholeTitle(title: string, still: StillTitle, label: string): void {
	const { width, height } = SMALLEST_VIEWPORT;
	expect(still.visibility, `${label}: the name is shown`).toBe('visible');
	expect(still.letters.map((box) => box.letter).join(''), `${label}: every letter`).toBe(
		title.replaceAll(/\s/gu, ''),
	);
	still.letters.forEach((box, index) => {
		const where = `${label}: letter ${index + 1} (${box.letter})`;
		expect(box.right - box.left, `${where} has a width`).toBeGreaterThan(0);
		expect(box.left, `${where} from the left edge`).toBeGreaterThanOrEqual(0);
		expect(box.right, `${where} to the right edge`).toBeLessThanOrEqual(width);
		expect(box.top, `${where} from the top`).toBeGreaterThanOrEqual(0);
		expect(box.bottom, `${where} to the bottom`).toBeLessThanOrEqual(height);
		const previous = still.letters[index - 1];
		if (previous !== undefined) {
			const sameLine = Math.round(box.top) === Math.round(previous.top);
			const after = sameLine ? box.left >= previous.right : box.top >= previous.bottom;
			expect(after, `${where} after the letter before it`).toBe(true);
		}
	});
}

test.describe('still name at 320 × 568', () => {
	test.use({ viewport: SMALLEST_VIEWPORT, deviceScaleFactor: 1 });

	for (const { name, title } of TITLES) {
		test(`${name} is on one line, and whole with text spacing`, async ({ page }) => {
			const query = `renderer=reduced-motion&title=${encodeURIComponent(title)}`;
			const plain = await startPausedIntro(page, query);
			await plain.goTo(0);
			const onOneLine = await stillTitle(page);
			expectWholeTitle(title, onOneLine, 'at the spacing of the face');
			expect(lineCount(onOneLine.letters), 'one line at the spacing of the face').toBe(1);

			await page.addStyleTag({ content: TEXT_SPACING_CSS });
			expectWholeTitle(title, await stillTitle(page), 'with text spacing');
		});
	}
});
