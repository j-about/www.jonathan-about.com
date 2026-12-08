/**
 * Safe Markdown document: the subset of Markdown the website renders
 * (paragraphs, headings, lists, links, emphasis and inline code).
 *
 * The server parses Markdown stored in Directus into this structure
 * (`app/server/markdown.server.ts`); every link in it has already been
 * validated. Components render it as React elements, so no HTML string from
 * content ever reaches the page.
 */

export type SafeInline =
	| { readonly type: 'text'; readonly value: string }
	| { readonly type: 'emphasis'; readonly children: readonly SafeInline[] }
	| { readonly type: 'strong'; readonly children: readonly SafeInline[] }
	| { readonly type: 'code'; readonly value: string }
	| { readonly type: 'break' }
	| {
			readonly type: 'link';
			readonly href: string;
			readonly external: boolean;
			readonly children: readonly SafeInline[];
	  };

export interface SafeListItem {
	readonly blocks: readonly SafeBlock[];
}

export type SafeBlock =
	| { readonly type: 'paragraph'; readonly children: readonly SafeInline[] }
	| {
			readonly type: 'heading';
			/** Depth relative to the document's highest heading: 1 for the highest. */
			readonly depth: number;
			readonly children: readonly SafeInline[];
	  }
	| {
			readonly type: 'list';
			readonly ordered: boolean;
			readonly start: number | null;
			readonly items: readonly SafeListItem[];
	  };

export interface SafeMarkdown {
	readonly blocks: readonly SafeBlock[];
}

function inlineNodeText(node: SafeInline): string {
	switch (node.type) {
		case 'text':
		case 'code':
			return node.value;
		case 'break':
			return ' ';
		case 'emphasis':
		case 'strong':
		case 'link':
			return inlineText(node.children);
	}
}

/** Plain text of inline content, for labels and comparisons. */
export function inlineText(children: readonly SafeInline[]): string {
	return children.map(inlineNodeText).join('');
}
