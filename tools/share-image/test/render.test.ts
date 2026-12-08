import { describe, expect, it } from 'vitest';
import {
	renderShareImage,
	SHARE_IMAGE_SIZE,
	ShareImageError,
	shareImageSvg,
} from '../src/render.ts';

const CONTENT = {
	fullName: 'Jonathan About',
	jobTitle: 'Software Engineer',
	expertise: ['Data/MLOps Engineering', 'Web Development'],
	host: 'www.jonathan-about.com',
} as const;

function pngSize(png: Buffer): { width: number; height: number } {
	expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
	return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

describe('shareImageSvg', () => {
	it('prints the prompt, the profile and the host in the terminal face', () => {
		const svg = shareImageSvg(CONTENT);
		for (const text of [
			'jonathan@about:~$ whoami',
			'Jonathan About',
			'Software Engineer',
			'Data/MLOps Engineering · Web Development',
			'www.jonathan-about.com',
		]) {
			expect(svg).toContain(`>${text}</text>`);
		}
		expect(svg).toContain('font-family="Courier Prime"');
	});

	it('escapes markup in content', () => {
		expect(shareImageSvg({ ...CONTENT, jobTitle: 'R&D <lead>' })).toContain('R&amp;D &lt;lead&gt;');
	});

	it('refuses lines that do not fit or that the face cannot draw', () => {
		expect(() => shareImageSvg({ ...CONTENT, fullName: 'X'.repeat(30) })).toThrow(ShareImageError);
		expect(() => shareImageSvg({ ...CONTENT, jobTitle: 'エンジニア' })).toThrow(/no glyph/);
	});
});

describe('renderShareImage', () => {
	it('renders a 1200 × 630 PNG, identically twice', async () => {
		const first = await renderShareImage(CONTENT);
		const second = await renderShareImage(CONTENT);
		expect(pngSize(first)).toEqual(SHARE_IMAGE_SIZE);
		expect(first.equals(second)).toBe(true);
	});
});
