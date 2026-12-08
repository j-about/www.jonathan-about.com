/**
 * Connects the page to the Directus Visual Editor. Browser only: the library
 * is loaded on demand, in preview mode, when the page is framed by the
 * Studio.
 */

/** Activates the elements marked `data-directus`; returns a function that deactivates them. */
export async function startVisualEditing(
	directusUrl: string,
	onSaved: () => void,
): Promise<() => void> {
	const { apply } = await import('@directus/visual-editing');
	const handle = await apply({ directusUrl, onSaved });
	return () => {
		handle?.remove();
	};
}
