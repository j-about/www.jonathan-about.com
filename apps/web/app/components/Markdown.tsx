/**
 * Renders a safe Markdown document (`app/lib/markdown.ts`) as React elements.
 *
 * Top-level blocks are terminal blocks (`data-block`); a list is a sequence
 * of blocks, one per item. Items of ordered lists carry their number, so the
 * numbering holds when a screen shows only part of the list. Headings are
 * offset by `headingLevel` so that the highest heading of the document sits
 * under the heading of its section.
 */

import type { ReactNode } from 'react';
import type { SafeBlock, SafeInline, SafeListItem, SafeMarkdown } from '../lib/markdown.ts';

function inlineNode(node: SafeInline, key: string): ReactNode {
	switch (node.type) {
		case 'text':
			return node.value;
		case 'code':
			return <code key={key}>{node.value}</code>;
		case 'break':
			return <br key={key} />;
		case 'emphasis':
			return (
				<em key={key}>
					<Inline nodes={node.children} />
				</em>
			);
		case 'strong':
			return (
				<strong key={key}>
					<Inline nodes={node.children} />
				</strong>
			);
		case 'link':
			return (
				<a
					key={key}
					href={node.href}
					rel={node.external ? 'external noopener noreferrer' : undefined}
				>
					<Inline nodes={node.children} />
				</a>
			);
	}
}

function Inline({ nodes }: { readonly nodes: readonly SafeInline[] }): ReactNode {
	return nodes.map((node, index) => inlineNode(node, `${node.type}-${index}`));
}

type HeadingTag = 'h2' | 'h3' | 'h4' | 'h5' | 'h6';

function headingTag(level: number): HeadingTag {
	switch (Math.min(Math.max(level, 2), 6)) {
		case 2:
			return 'h2';
		case 3:
			return 'h3';
		case 4:
			return 'h4';
		case 5:
			return 'h5';
		default:
			return 'h6';
	}
}

function ListItemContent({
	item,
	headingLevel,
}: {
	readonly item: SafeListItem;
	readonly headingLevel: number;
}): ReactNode {
	const [first, ...rest] = item.blocks;
	if (first?.type === 'paragraph' && rest.length === 0) {
		return <Inline nodes={first.children} />;
	}
	return item.blocks.map((block, index) => (
		<Block key={`${block.type}-${index}`} block={block} headingLevel={headingLevel} nested />
	));
}

function Block({
	block,
	headingLevel,
	nested,
}: {
	readonly block: SafeBlock;
	readonly headingLevel: number;
	readonly nested: boolean;
}): ReactNode {
	const blockProps = nested ? {} : { 'data-block': '' };
	switch (block.type) {
		case 'paragraph':
			return (
				<p {...blockProps}>
					<Inline nodes={block.children} />
				</p>
			);
		case 'heading': {
			const Tag = headingTag(headingLevel + block.depth - 1);
			return (
				<Tag {...blockProps} {...(nested ? {} : { 'data-keep-with-next': '' })}>
					<Inline nodes={block.children} />
				</Tag>
			);
		}
		case 'list': {
			const first = block.start ?? 1;
			const items = block.items.map((item, index) => (
				<li key={index} value={block.ordered ? first + index : undefined} {...blockProps}>
					<ListItemContent item={item} headingLevel={headingLevel} />
				</li>
			));
			return block.ordered ? <ol start={block.start ?? undefined}>{items}</ol> : <ul>{items}</ul>;
		}
	}
}

export function Markdown({
	document,
	headingLevel,
}: {
	readonly document: SafeMarkdown;
	/** Level of the document's highest heading (2 for `<h2>`). */
	readonly headingLevel: number;
}): ReactNode {
	return document.blocks.map((block, index) => (
		<Block key={index} block={block} headingLevel={headingLevel} nested={false} />
	));
}
