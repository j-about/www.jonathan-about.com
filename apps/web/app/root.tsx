/**
 * The HTML document, rendered on the server and hydrated in the browser.
 *
 * `App` holds the route data of the location (`app/lib/data-store.ts`) and
 * its revalidation; `Document` renders `<head>` (metadata of the page,
 * stylesheet, font preload, module preloads) and the terminal frame, the
 * gate and the visual editing bridge, once for the whole document, so that
 * they persist across client-side navigation and error pages.
 *
 * React writes `<head>` in this order, whatever the order of its children:
 * the charset and viewport `<meta>`, the module preloads of the client entry
 * and of its imports, then the other `<meta>`, `<title>` and `<link>`
 * elements in render order (the stylesheet excepted), then the remaining
 * children in place, in render order: the JSON-LD data block of the page,
 * the consent and analytics scripts when both IDs are set
 * (`TrackingScripts`), the start script with, on first visits only, the gate
 * decision (one inline script, `app/lib/start.ts` and `app/lib/gate.ts`), on
 * first visits the style rules that hide the gate's markup unless it shows
 * and the terminal while it does (`GATE_STYLE`), and the stylesheet. So the
 * first scripts that run are the consent defaults and Cookiebot, which the
 * parser waits for. The JSON data block at the end of `<body>` holds the
 * data the document was rendered with, which the client hydrates from
 * (`app/entry.client.tsx`). The content of `<body>` is one Suspense
 * boundary: it hydrates in one pass, so the effects of the terminal frame
 * see the page already hydrated, and the application has started once its
 * layout effects have run (`ApplicationStart`).
 */

import terminalFontUrl from '@jonathan-about/fonts/files/terminal-courier-prime-400.woff2?url';
import { type ReactNode, Suspense, useEffect, useMemo, useState, useTransition } from 'react';
import { preloadModule } from 'react-dom';
import { useLocation } from 'react-router';
import appStylesUrl from './app.css?url';
import { Meta } from './components/Meta.tsx';
import { PageErrorBoundary } from './components/PageErrorBoundary.tsx';
import { TerminalFrame } from './components/Terminal.tsx';
import { TrackingScripts } from './components/TrackingScripts.tsx';
import { VisualEditing } from './components/VisualEditing.tsx';
import type { RouteDataStore } from './lib/data-store.ts';
import { EditableProvider } from './lib/editable.tsx';
import { ExperienceProvider } from './lib/experience.tsx';
import { GATE_SCRIPT, GATE_STYLE } from './lib/gate.ts';
import { routeHead } from './lib/head.ts';
import { InlineScript, useNonce } from './lib/nonce.tsx';
import { DOCUMENT_PAYLOAD_ID, type DocumentState, dataKey } from './lib/route-data.ts';
import { RouteDataProvider, useRouteData } from './lib/route-data-context.tsx';
import { useScrollRestoration } from './lib/scroll.ts';
import { ApplicationStart, START_SCRIPT } from './lib/start.ts';
import { ErrorPage, PageRoutes } from './pages.tsx';

export interface DocumentProps {
	readonly documentState: DocumentState;
	/** Text of the JSON data block, as the server serialised it. */
	readonly payloadText: string;
	/** Module preloads of the client entry's imports; rendered by the server only. */
	readonly modulePreloads: readonly string[];
}

function Document({ documentState, payloadText, modulePreloads }: DocumentProps): ReactNode {
	const nonce = useNonce();
	const location = useLocation();
	const data = useRouteData();
	const { layout } = data;
	const showGate = documentState.showGate && layout !== null;
	const tracking = layout?.chrome.tracking ?? null;
	for (const href of modulePreloads) {
		preloadModule(href, { as: 'script', ...(nonce === undefined ? {} : { nonce }) });
	}
	return (
		<html lang="en" dir="ltr">
			<head>
				<meta charSet="utf-8" />
				<meta name="viewport" content="width=device-width, initial-scale=1" />
				<meta name="color-scheme" content="dark" />
				<meta name="theme-color" content="#000000" />
				<meta property="csp-nonce" nonce={nonce} suppressHydrationWarning />
				<Meta descriptors={routeHead(data)} />
				<link
					nonce={nonce}
					suppressHydrationWarning
					rel="preload"
					href={terminalFontUrl}
					as="font"
					type="font/woff2"
					crossOrigin="anonymous"
				/>
				<link
					nonce={nonce}
					suppressHydrationWarning
					rel="icon"
					href="/favicon.svg"
					type="image/svg+xml"
				/>
				{tracking === null ? null : <TrackingScripts tracking={tracking} />}
				<InlineScript code={showGate ? `${START_SCRIPT}${GATE_SCRIPT}` : START_SCRIPT} />
				{showGate ? <style>{GATE_STYLE}</style> : null}
				<link nonce={nonce} suppressHydrationWarning rel="stylesheet" href={appStylesUrl} />
			</head>
			<body>
				<Suspense fallback={null}>
					<ApplicationStart>
						<EditableProvider enabled={documentState.preview && layout !== null}>
							<ExperienceProvider
								showGate={showGate}
								intro={layout?.intro ?? null}
								introModules={documentState.introModules}
								labels={layout?.chrome.labels ?? null}
								name={layout?.siteName ?? ''}
							>
								<TerminalFrame chrome={layout?.chrome ?? null} commands={layout?.commands ?? null}>
									<PageErrorBoundary locationKey={location.key} fallback={<ErrorPage />}>
										<PageRoutes />
									</PageErrorBoundary>
								</TerminalFrame>
							</ExperienceProvider>
						</EditableProvider>
						{documentState.visualEditorOrigin === null || layout === null ? null : (
							<VisualEditing directusUrl={documentState.visualEditorOrigin} />
						)}
					</ApplicationStart>
				</Suspense>
				<script
					type="application/json"
					id={DOCUMENT_PAYLOAD_ID}
					suppressHydrationWarning
					dangerouslySetInnerHTML={{ __html: payloadText }}
				/>
			</body>
		</html>
	);
}

export interface AppProps extends DocumentProps {
	readonly store: RouteDataStore;
}

export function App({ store, ...documentProps }: AppProps): ReactNode {
	const location = useLocation();
	const key = dataKey(location);
	const [revision, setRevision] = useState(0);
	const [pending, startRevalidation] = useTransition();
	const data = store.read(key, revision);

	useEffect(() => {
		store.retain(key, revision);
	}, [store, key, revision]);

	useScrollRestoration();

	const revalidator = useMemo(
		() => ({
			revalidate: () => {
				startRevalidation(() => {
					setRevision((current) => current + 1);
				});
			},
			pending,
		}),
		[pending],
	);

	return (
		<RouteDataProvider data={data} revalidator={revalidator}>
			<Document {...documentProps} />
		</RouteDataProvider>
	);
}
