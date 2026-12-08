/**
 * Attributes of the Directus Visual Editor.
 *
 * In preview mode, elements that render a Directus item carry a
 * `data-directus` attribute naming the collection, the item and the fields
 * they show; `@directus/visual-editing` turns them into edit buttons when the
 * page is framed by the Studio. Outside preview mode no attribute is
 * rendered, so the public pages expose no collection or field names.
 */

import { createContext, type ReactNode, useContext } from 'react';

export interface EditTarget {
	readonly collection: string;
	readonly item: number;
	readonly fields: readonly string[];
}

export interface EditAttributes {
	readonly 'data-directus'?: string;
}

const EditableContext = createContext(false);

export function EditableProvider({
	enabled,
	children,
}: {
	readonly enabled: boolean;
	readonly children: ReactNode;
}): ReactNode {
	return <EditableContext value={enabled}>{children}</EditableContext>;
}

/**
 * Value of a `data-directus` attribute, in the format of `setAttr` of
 * `@directus/visual-editing`: `collection:…;item:…;fields:…;mode:…`. One field
 * opens a popover next to the element, several open the item drawer.
 */
export function editAttribute(target: EditTarget): string {
	const mode = target.fields.length === 1 ? 'popover' : 'drawer';
	return `collection:${target.collection};item:${target.item};fields:${target.fields.join(',')};mode:${mode}`;
}

/** Returns a function that gives the edit attributes of a target, empty outside preview mode. */
export function useEditAttributes(): (target: EditTarget) => EditAttributes {
	const enabled = useContext(EditableContext);
	return (target) => (enabled ? { 'data-directus': editAttribute(target) } : {});
}
