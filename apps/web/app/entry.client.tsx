/**
 * Hydrates the server-rendered document with the data it was rendered with,
 * read from its JSON data block. After hydration, links navigate on the
 * client: the document, and everything it holds (audio, WebGL contexts),
 * stays in place, and each new location's data comes from the data endpoint.
 */

import '@vitejs/plugin-react/preamble';
import { StrictMode, startTransition } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { createRouteDataStore } from './lib/data-store.ts';
import { DOCUMENT_PAYLOAD_ID, dataKey, parseDocumentPayload } from './lib/route-data.ts';
import { keyHistoryEntries } from './lib/scroll.ts';
import { App } from './root.tsx';

const NO_MODULE_PRELOADS: readonly string[] = [];

const payloadText = document.getElementById(DOCUMENT_PAYLOAD_ID)?.textContent ?? null;
const payload = payloadText === null ? null : parseDocumentPayload(payloadText);

if (payloadText === null || payload === null) {
	reportError(new Error(`The document has no valid data block #${DOCUMENT_PAYLOAD_ID}`));
} else {
	keyHistoryEntries();
	const store = createRouteDataStore({ key: dataKey(window.location), data: payload.data });
	startTransition(() => {
		hydrateRoot(
			document,
			<StrictMode>
				<BrowserRouter>
					<App
						store={store}
						documentState={payload.document}
						payloadText={payloadText}
						modulePreloads={NO_MODULE_PRELOADS}
					/>
				</BrowserRouter>
			</StrictMode>,
		);
	});
}
