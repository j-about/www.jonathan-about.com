/**
 * The default share image of the content seed: a 1200 × 630 terminal screen
 * that runs `whoami` and prints the profile, in the terminal face and colours
 * of the website. The SVG is laid out on the character grid of the face (every
 * glyph has the same advance) and rasterised by resvg with that face only, so
 * that no system font takes part.
 */

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { advanceEm, charactersOf, terminalFont } from '@jonathan-about/fonts';
import { TERMINAL_COLOURS } from '@jonathan-about/shared/terminal';
import { Resvg } from '@resvg/resvg-js';
import { decompress } from 'wawoff2';

export const SHARE_IMAGE_SIZE = { width: 1200, height: 630 } as const;

const MARGIN = 96;
const PROMPT = 'jonathan@about:~$ whoami';

export interface ShareImageContent {
	readonly fullName: string;
	readonly jobTitle: string;
	readonly expertise: readonly string[];
	readonly host: string;
}

interface Line {
	readonly text: string;
	readonly size: number;
	readonly baseline: number;
	readonly opacity: number;
}

export class ShareImageError extends Error {
	override readonly name = 'ShareImageError';
}

function escapeXml(text: string): string {
	return text
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');
}

const ADVANCE_EM = advanceEm(terminalFont.metrics);
const SUPPORTED = new Set(charactersOf(terminalFont));

/** Fails when a line holds a character the face lacks or does not fit between the margins. */
function assertFits(line: Line): void {
	for (const character of line.text) {
		if (!SUPPORTED.has(character)) {
			throw new ShareImageError(
				`The terminal face has no glyph for ${JSON.stringify(character)} in ${JSON.stringify(line.text)}`,
			);
		}
	}
	const width = [...line.text].length * ADVANCE_EM * line.size;
	if (width > SHARE_IMAGE_SIZE.width - 2 * MARGIN) {
		throw new ShareImageError(
			`${JSON.stringify(line.text)} is ${width.toFixed(0)} px wide at ${String(line.size)} px; at most ${String(SHARE_IMAGE_SIZE.width - 2 * MARGIN)} px fit`,
		);
	}
}

export function shareImageSvg(content: ShareImageContent): string {
	const lines: Line[] = [
		{ text: PROMPT, size: 36, baseline: 158, opacity: 1 },
		{ text: content.fullName, size: 88, baseline: 296, opacity: 1 },
		{ text: content.jobTitle, size: 42, baseline: 372, opacity: 1 },
		{ text: content.expertise.join(' · '), size: 32, baseline: 432, opacity: 1 },
		{ text: content.host, size: 30, baseline: 534, opacity: 0.8 },
	];
	for (const line of lines) {
		assertFits(line);
	}
	const prompt = lines[0] as Line;
	const cursorX = MARGIN + ([...PROMPT].length + 1) * ADVANCE_EM * prompt.size;
	const cursorWidth = ADVANCE_EM * prompt.size;
	const text = lines
		.map(
			(line) =>
				`<text x="${String(MARGIN)}" y="${String(line.baseline)}" font-size="${String(line.size)}" fill-opacity="${String(line.opacity)}">${escapeXml(line.text)}</text>`,
		)
		.join('');
	const { width, height } = SHARE_IMAGE_SIZE;
	return [
		`<svg xmlns="http://www.w3.org/2000/svg" width="${String(width)}" height="${String(height)}" viewBox="0 0 ${String(width)} ${String(height)}">`,
		'<defs><filter id="glow" x="-10%" y="-40%" width="120%" height="180%">',
		`<feGaussianBlur in="SourceAlpha" stdDeviation="5" result="blur"/>`,
		`<feFlood flood-color="${TERMINAL_COLOURS.glow}" flood-opacity="0.75"/>`,
		'<feComposite in2="blur" operator="in" result="halo"/>',
		'<feMerge><feMergeNode in="halo"/><feMergeNode in="SourceGraphic"/></feMerge>',
		'</filter></defs>',
		`<rect width="${String(width)}" height="${String(height)}" fill="${TERMINAL_COLOURS.background}"/>`,
		`<g filter="url(#glow)" font-family="${terminalFont.family}" fill="${TERMINAL_COLOURS.text}" xml:space="preserve">${text}</g>`,
		`<rect x="${cursorX.toFixed(2)}" y="${String(prompt.baseline - prompt.size * 0.78)}" width="${cursorWidth.toFixed(2)}" height="${String(prompt.size * 0.96)}" fill="${TERMINAL_COLOURS.cursor}"/>`,
		'</svg>',
	].join('');
}

/** Renders the image as PNG bytes. */
export async function renderShareImage(content: ShareImageContent): Promise<Buffer> {
	const file = terminalFont.files[0];
	if (file === undefined) {
		throw new ShareImageError('The terminal face declares no file');
	}
	const truetype = await decompress(await readFile(fileURLToPath(file.url)));
	const directory = await mkdtemp(join(tmpdir(), 'share-image-'));
	try {
		const fontPath = join(directory, 'terminal.ttf');
		await writeFile(fontPath, truetype);
		const resvg = new Resvg(shareImageSvg(content), {
			font: {
				fontFiles: [fontPath],
				loadSystemFonts: false,
				defaultFontFamily: terminalFont.family,
			},
			fitTo: { mode: 'original' },
			shapeRendering: 2,
			textRendering: 1,
		});
		return Buffer.from(resvg.render().asPng());
	} finally {
		await rm(directory, { recursive: true, force: true });
	}
}
