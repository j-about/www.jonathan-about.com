/**
 * Visual editing in preview mode. When the page is framed (by the Directus
 * Studio's Visual Editor), the elements marked `data-directus` become
 * editable; after a save, the data of the location is loaded again, so the
 * page shows the saved content read straight from Directus (preview mode
 * bypasses the cache). The elements are activated again after every
 * navigation and revalidation, as the page may then render other items.
 */

import { type ReactNode, useEffect, useRef } from 'react';
import { useLocation } from 'react-router';
import { useRevalidator } from '../lib/route-data-context.tsx';
import { startVisualEditing } from '../lib/visual-editing.client.ts';

export function VisualEditing({ directusUrl }: { readonly directusUrl: string }): ReactNode {
	const location = useLocation();
	const revalidator = useRevalidator();
	const revalidateRef = useRef(revalidator.revalidate);
	revalidateRef.current = revalidator.revalidate;
	const idle = !revalidator.pending;

	useEffect(() => {
		if (!idle || location.key === '' || window.parent === window) {
			return;
		}
		let stop: (() => void) | null = null;
		let cancelled = false;
		startVisualEditing(directusUrl, () => {
			revalidateRef.current();
		}).then(
			(deactivate) => {
				if (cancelled) {
					deactivate();
				} else {
					stop = deactivate;
				}
			},
			() => {
				stop = null;
			},
		);
		return () => {
			cancelled = true;
			stop?.();
		};
	}, [directusUrl, location.key, idle]);

	return null;
}
