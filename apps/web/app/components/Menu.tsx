/**
 * Menu of the pages marked `show_in_menu`, rendered as terminal buttons
 * (`[ skills ]`). Each entry is a real link, so the menu works before and
 * without JavaScript; the brackets are decoration and are hidden from
 * assistive technologies.
 */

import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { PageEntry } from '../lib/content.ts';
import { useEditAttributes } from '../lib/editable.tsx';

export function BracketLabel({ children }: { readonly children: ReactNode }): ReactNode {
	return (
		<>
			<span aria-hidden="true">[ </span>
			{children}
			<span aria-hidden="true"> ]</span>
		</>
	);
}

export function Menu({
	pages,
	currentPath,
}: {
	readonly pages: readonly PageEntry[];
	readonly currentPath: string;
}): ReactNode {
	const editAttributes = useEditAttributes();
	const entries = pages.filter((page) => page.showInMenu && page.command !== '');
	if (entries.length === 0) {
		return null;
	}
	return (
		<nav className="menu" data-block="menu">
			<ul>
				{entries.map((page) => (
					<li key={page.id}>
						<Link
							className="button"
							to={page.route}
							aria-current={page.route === currentPath ? 'page' : undefined}
							{...editAttributes({ collection: 'pages', item: page.id, fields: ['command_label'] })}
						>
							<BracketLabel>{page.command}</BracketLabel>
						</Link>
					</li>
				))}
			</ul>
		</nav>
	);
}
