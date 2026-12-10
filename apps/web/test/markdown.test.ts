import { describe, expect, it } from 'vitest';
import { inlineText, type SafeBlock } from '../app/lib/markdown.ts';
import { parseSafeMarkdown } from '../app/server/markdown.server.ts';

function blocks(markdown: string): readonly SafeBlock[] {
	return parseSafeMarkdown(markdown).document.blocks;
}

describe('parseSafeMarkdown', () => {
	it('keeps paragraphs, emphasis, strong emphasis, inline code and breaks', () => {
		expect(blocks('Hello *you* and **me**, `npm`  \nnext')).toEqual([
			{
				type: 'paragraph',
				children: [
					{ type: 'text', value: 'Hello ' },
					{ type: 'emphasis', children: [{ type: 'text', value: 'you' }] },
					{ type: 'text', value: ' and ' },
					{ type: 'strong', children: [{ type: 'text', value: 'me' }] },
					{ type: 'text', value: ', ' },
					{ type: 'code', value: 'npm' },
					{ type: 'break' },
					{ type: 'text', value: 'next' },
				],
			},
		]);
	});

	it('makes heading levels relative to the highest heading', () => {
		const parsed = blocks('### Owner\n\ntext\n\n#### Detail');
		expect(parsed.map((block) => (block.type === 'heading' ? block.depth : 0))).toEqual([1, 0, 2]);
	});

	it('keeps lists with their start number', () => {
		expect(blocks('3. three\n4. four')).toEqual([
			{
				type: 'list',
				ordered: true,
				start: 3,
				items: [
					{ blocks: [{ type: 'paragraph', children: [{ type: 'text', value: 'three' }] }] },
					{ blocks: [{ type: 'paragraph', children: [{ type: 'text', value: 'four' }] }] },
				],
			},
		]);
	});

	it('renders raw HTML as text, never as markup', () => {
		expect(blocks('<script>alert(1)</script>')).toEqual([
			{ type: 'paragraph', children: [{ type: 'text', value: '<script>alert(1)</script>' }] },
		]);
		expect(blocks('a <b onclick="x">b</b>')).toEqual([
			{
				type: 'paragraph',
				children: [
					{ type: 'text', value: 'a ' },
					{ type: 'text', value: '<b onclick="x">' },
					{ type: 'text', value: 'b' },
					{ type: 'text', value: '</b>' },
				],
			},
		]);
	});

	it('counts the links whose URL the policy refuses', () => {
		expect(
			parseSafeMarkdown(
				'[a](javascript:alert(1)) [b](//evil.example) [c](https://ok.example) [d][r] [e](#top)\n\n' +
					'- [f](data:text/html,x)\n\n[r]: /.//evil.example',
			).refusedLinks,
		).toBe(4);
		expect(
			parseSafeMarkdown('[a](https://ok.example) [b](mailto:a@example.com) text').refusedLinks,
		).toBe(0);
	});

	it('keeps allowed links and drops the target of dangerous ones', () => {
		expect(
			blocks('[site](https://example.com) [mail](mailto:a@example.com) [x](javascript:alert(1))'),
		).toEqual([
			{
				type: 'paragraph',
				children: [
					{
						type: 'link',
						href: 'https://example.com/',
						external: true,
						children: [{ type: 'text', value: 'site' }],
					},
					{ type: 'text', value: ' ' },
					{
						type: 'link',
						href: 'mailto:a@example.com',
						external: false,
						children: [{ type: 'text', value: 'mail' }],
					},
					{ type: 'text', value: ' ' },
					{ type: 'text', value: 'x' },
				],
			},
		]);
	});

	it('drops site paths that would leave the site once their dot segments are resolved', () => {
		expect(blocks('[a](/.//evil.example) [b](/..//evil.example) [c](/%2e//evil.example)')).toEqual([
			{
				type: 'paragraph',
				children: [
					{ type: 'text', value: 'a' },
					{ type: 'text', value: ' ' },
					{ type: 'text', value: 'b' },
					{ type: 'text', value: ' ' },
					{ type: 'text', value: 'c' },
				],
			},
		]);
	});

	it('resolves reference links through their definitions', () => {
		expect(blocks('[docs][d]\n\n[d]: https://example.com/docs')).toEqual([
			{
				type: 'paragraph',
				children: [
					{
						type: 'link',
						href: 'https://example.com/docs',
						external: true,
						children: [{ type: 'text', value: 'docs' }],
					},
				],
			},
		]);
	});

	it('replaces images with their alternative text and unwraps quotes and code blocks', () => {
		expect(
			blocks('![logo](https://example.com/a.png)\n\n> quoted\n\n```\ncode\n```\n\n---'),
		).toEqual([
			{ type: 'paragraph', children: [{ type: 'text', value: 'logo' }] },
			{ type: 'paragraph', children: [{ type: 'text', value: 'quoted' }] },
			{ type: 'paragraph', children: [{ type: 'code', value: 'code' }] },
		]);
	});

	it('returns an empty document for empty input', () => {
		expect(blocks('')).toEqual([]);
	});
});

describe('inlineText', () => {
	it('flattens inline content into plain text', () => {
		const [paragraph] = blocks('**Bold** [link](https://example.com) `code`');
		expect(paragraph?.type === 'paragraph' ? inlineText(paragraph.children) : null).toBe(
			'Bold link code',
		);
	});
});
