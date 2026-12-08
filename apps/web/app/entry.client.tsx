/**
 * Hydrates the server-rendered document. After hydration, links navigate on
 * the client: the document, and everything it holds (audio, WebGL contexts),
 * stays in place.
 */

import { StrictMode, startTransition } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { HydratedRouter } from 'react-router/dom';

startTransition(() => {
	hydrateRoot(
		document,
		<StrictMode>
			<HydratedRouter />
		</StrictMode>,
	);
});
