import { advanceEm, terminalFont } from '@jonathan-about/fonts';
import { describe, expect, it } from 'vitest';
import { resolveContent } from '../../content.ts';
import { SEED_CONTENT } from '../../fixtures/seed-content.ts';
import { spacedTitle, stillTitleFontSize } from './renderer.ts';

/** Font size, in CSS px, that the CSS of `stillTitleFontSize` gives on a screen `width` px wide. */
function fontSizeAt(css: string, width: number): number {
	const match = /^min\(clamp\(16px, 3\.4vw, 40px\), ([0-9.]+)vw\)$/u.exec(css);
	if (match?.[1] === undefined) {
		throw new Error(`Unexpected font size: ${css}`);
	}
	const usual = Math.min(40, Math.max(16, (3.4 * width) / 100));
	return Math.min(usual, (Number(match[1]) * width) / 100);
}

function lineWidth(words: readonly string[], fontSize: number): number {
	return Array.from(spacedTitle(words)).length * advanceEm(terminalFont.metrics) * fontSize;
}

describe('still title', () => {
	const seedWords = resolveContent(SEED_CONTENT).titleWords;

	it('keeps the usual size for the seed name, down to the smallest supported screen', () => {
		const css = stillTitleFontSize(seedWords);
		expect(fontSizeAt(css, 320)).toBe(16);
		expect(fontSizeAt(css, 1280)).toBe(40);
		expect(lineWidth(seedWords, 16)).toBeLessThanOrEqual(320 * 0.9);
	});

	it('shrinks a long name so that its single line takes at most 90 % of the width', () => {
		const words = ['ABCDEFGHIJKLMNOPQRST', 'ABCDEFGHIJKLMNOPQRS'];
		for (const width of [320, 390, 1280]) {
			const size = fontSizeAt(stillTitleFontSize(words), width);
			expect(lineWidth(words, size)).toBeLessThanOrEqual(width * 0.9);
			expect(lineWidth(words, size)).toBeGreaterThan(width * 0.899);
		}
	});
});
