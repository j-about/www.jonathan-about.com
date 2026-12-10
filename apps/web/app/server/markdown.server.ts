/**
 * Parses Markdown stored in Directus into the safe subset the website renders.
 *
 * The Markdown is parsed as CommonMark into an mdast tree, then copied node by
 * node into a `SafeMarkdown` document that only knows paragraphs, headings,
 * lists, links, emphasis, strong emphasis, inline code and line breaks:
 *
 * - raw HTML is kept as literal text, never as markup;
 * - images become their alternative text;
 * - block quotes are unwrapped and code blocks become inline code;
 * - thematic breaks and link definitions are dropped;
 * - a link (or reference link) whose URL the Markdown link policy refuses is
 *   rendered as its text only, and counted in `refusedLinks`.
 *
 * Heading levels are made relative to the document's highest heading, so that
 * the page decides where the document's headings sit in its outline.
 */

import type { Definition, Nodes, PhrasingContent, RootContent } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { LINK_POLICIES, toSafeLink } from '../lib/links.ts';
import type { SafeBlock, SafeInline, SafeListItem, SafeMarkdown } from '../lib/markdown.ts';

type Definitions = ReadonlyMap<string, Definition>;

/** Link definitions of the document, and the number of links refused so far. */
interface ParseState {
	readonly definitions: Definitions;
	refusedLinks: number;
}

/** A Markdown field parsed into the safe subset. */
export interface ParsedMarkdown {
	readonly document: SafeMarkdown;
	/** Links rendered as their text only, because the link policy refused their URL. */
	readonly refusedLinks: number;
}

function collectDefinitions(nodes: readonly Nodes[], into: Map<string, Definition>): void {
	for (const node of nodes) {
		if (node.type === 'definition') {
			if (!into.has(node.identifier)) {
				into.set(node.identifier, node);
			}
		} else if ('children' in node) {
			collectDefinitions(node.children, into);
		}
	}
}

function linkTarget(url: string, state: ParseState): { href: string; external: boolean } | null {
	const link = toSafeLink(url, LINK_POLICIES.markdown);
	if (link === null) {
		state.refusedLinks += 1;
		return null;
	}
	return { href: link.href, external: link.kind === 'external' };
}

function inlines(nodes: readonly PhrasingContent[], state: ParseState): SafeInline[] {
	const result: SafeInline[] = [];
	for (const node of nodes) {
		result.push(...inline(node, state));
	}
	return result;
}

function inline(node: PhrasingContent, state: ParseState): SafeInline[] {
	switch (node.type) {
		case 'text':
		case 'html':
			return node.value === '' ? [] : [{ type: 'text', value: node.value }];
		case 'inlineCode':
			return [{ type: 'code', value: node.value }];
		case 'break':
			return [{ type: 'break' }];
		case 'emphasis':
			return [{ type: 'emphasis', children: inlines(node.children, state) }];
		case 'strong':
			return [{ type: 'strong', children: inlines(node.children, state) }];
		case 'link': {
			const children = inlines(node.children, state);
			const target = linkTarget(node.url, state);
			return target === null ? children : [{ type: 'link', ...target, children }];
		}
		case 'linkReference': {
			const children = inlines(node.children, state);
			const definition = state.definitions.get(node.identifier);
			const target = definition === undefined ? null : linkTarget(definition.url, state);
			return target === null ? children : [{ type: 'link', ...target, children }];
		}
		case 'image':
		case 'imageReference':
			return node.alt === null || node.alt === undefined || node.alt === ''
				? []
				: [{ type: 'text', value: node.alt }];
		default:
			return 'children' in node ? inlines(node.children, state) : [];
	}
}

function hasContent(children: readonly SafeInline[]): boolean {
	return children.some((child) => child.type !== 'break');
}

function blocks(nodes: readonly RootContent[], state: ParseState): SafeBlock[] {
	const result: SafeBlock[] = [];
	for (const node of nodes) {
		switch (node.type) {
			case 'paragraph': {
				const children = inlines(node.children, state);
				if (hasContent(children)) {
					result.push({ type: 'paragraph', children });
				}
				break;
			}
			case 'heading': {
				const children = inlines(node.children, state);
				if (hasContent(children)) {
					result.push({ type: 'heading', depth: node.depth, children });
				}
				break;
			}
			case 'list': {
				const items: SafeListItem[] = node.children
					.map((item) => ({ blocks: blocks(item.children, state) }))
					.filter((item) => item.blocks.length > 0);
				if (items.length > 0) {
					result.push({
						type: 'list',
						ordered: node.ordered === true,
						start: node.ordered === true ? (node.start ?? 1) : null,
						items,
					});
				}
				break;
			}
			case 'blockquote':
				result.push(...blocks(node.children, state));
				break;
			case 'code':
				if (node.value !== '') {
					result.push({ type: 'paragraph', children: [{ type: 'code', value: node.value }] });
				}
				break;
			case 'html':
				if (node.value.trim() !== '') {
					result.push({ type: 'paragraph', children: [{ type: 'text', value: node.value }] });
				}
				break;
			default:
				break;
		}
	}
	return result;
}

function minimumHeadingDepth(list: readonly SafeBlock[]): number | null {
	let minimum: number | null = null;
	for (const block of list) {
		const depth =
			block.type === 'heading'
				? block.depth
				: block.type === 'list'
					? minimumHeadingDepth(block.items.flatMap((item) => item.blocks))
					: null;
		if (depth !== null && (minimum === null || depth < minimum)) {
			minimum = depth;
		}
	}
	return minimum;
}

function relativeHeading(block: SafeBlock, offset: number): SafeBlock {
	switch (block.type) {
		case 'heading':
			return { ...block, depth: block.depth - offset };
		case 'list':
			return {
				...block,
				items: block.items.map((item) => ({ blocks: relativeHeadings(item.blocks, offset) })),
			};
		case 'paragraph':
			return block;
	}
}

function relativeHeadings(list: readonly SafeBlock[], offset: number): SafeBlock[] {
	return list.map((block) => relativeHeading(block, offset));
}

/** Parses `markdown` into the safe subset; never throws on malformed input. */
export function parseSafeMarkdown(markdown: string): ParsedMarkdown {
	const tree = fromMarkdown(markdown);
	const definitions = new Map<string, Definition>();
	collectDefinitions(tree.children, definitions);
	const state: ParseState = { definitions, refusedLinks: 0 };
	const parsed = blocks(tree.children, state);
	const minimum = minimumHeadingDepth(parsed);
	return {
		document: { blocks: minimum === null ? parsed : relativeHeadings(parsed, minimum - 1) },
		refusedLinks: state.refusedLinks,
	};
}
