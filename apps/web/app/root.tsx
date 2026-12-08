/**
 * Root route: the HTML document, the content every page shares (labels,
 * menu, tracking IDs, intro, commands), the response headers middleware and
 * the error boundary that renders the 404, 503 and 500 pages.
 *
 * The layout renders the terminal frame and the gate once for the whole
 * document, so that they persist across client-side navigation and error
 * pages. `<head>` starts with two nonced inline scripts, both constants of the
 * application: the gate decision (first visits only) and, when both IDs are
 * set, the consent and analytics loader.
 */

import terminalFontUrl from '@jonathan-about/fonts/files/terminal-courier-prime-400.woff2?url';
import type { ReactNode } from 'react';
import {
	isRouteErrorResponse,
	Links,
	Meta,
	Outlet,
	Scripts,
	ScrollRestoration,
	useLocation,
	useRouteLoaderData,
} from 'react-router';
import type { Route } from './+types/root';
import appStylesUrl from './app.css?url';
import { ErrorOutput, NotFoundOutput, UnavailableOutput } from './components/Outputs.tsx';
import {
	type TerminalChrome,
	type TerminalCommands,
	TerminalFrame,
	TerminalPage,
} from './components/Terminal.tsx';
import { VisualEditing } from './components/VisualEditing.tsx';
import { EditableProvider } from './lib/editable.tsx';
import { isNotFoundPayload } from './lib/errors.ts';
import { ExperienceProvider } from './lib/experience.tsx';
import { GATE_SCRIPT } from './lib/gate.ts';
import { InlineScript, useNonce } from './lib/nonce.tsx';
import { ignorePageParameter } from './lib/revalidation.ts';
import { unknownCommand } from './lib/routes.ts';
import { NOINDEX_CONTENT } from './lib/seo.ts';
import { TRACKING_SCRIPT } from './lib/tracking.ts';
import { ContentUnavailableError } from './server/errors.server.ts';
import { showsGate } from './server/gate.server.ts';
import { readContent, requestScope } from './server/pages.server.ts';
import { responseHeadersMiddleware } from './server/response-headers.server.ts';

export const middleware: Route.MiddlewareFunction[] = [responseHeadersMiddleware];

export async function loader({ context, request }: Route.LoaderArgs) {
	const scope = requestScope(context);
	const layout = await readContent(scope.state.content.layout());
	let projects: TerminalCommands['projects'] = [];
	try {
		projects = (await scope.state.content.projects()).map(({ slug, title }) => ({ slug, title }));
	} catch (error) {
		if (!(error instanceof ContentUnavailableError)) {
			throw error;
		}
	}
	return {
		chrome: {
			labels: layout.site.labels,
			pages: layout.pages,
			tracking: layout.site.tracking,
		} satisfies TerminalChrome,
		commands: { projects, help: layout.site.commandHelp } satisfies TerminalCommands,
		intro: layout.intro,
		showGate: showsGate(request, scope.state.preview),
		siteName: layout.site.name,
		preview: scope.state.preview,
		/** Origin of the Directus Studio that may frame the website in preview mode. */
		visualEditorOrigin: scope.state.preview ? scope.services.environment.directusPublicUrl : null,
	};
}

export const shouldRevalidate = ignorePageParameter;

export const links: Route.LinksFunction = () => [
	{
		rel: 'preload',
		href: terminalFontUrl,
		as: 'font',
		type: 'font/woff2',
		crossOrigin: 'anonymous',
	},
	{ rel: 'stylesheet', href: appStylesUrl },
	{ rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' },
];

/** Metadata of the error pages; the page routes set their own. */
export const meta: Route.MetaFunction = ({ error, loaderData }) => {
	if (error === undefined) {
		return [];
	}
	const siteName = loaderData?.siteName ?? '';
	const suffix = siteName === '' ? '' : ` | ${siteName}`;
	if (isRouteErrorResponse(error) && error.status === 404) {
		const notFound = loaderData?.chrome.labels.notFound ?? '';
		const command = isNotFoundPayload(error.data) ? error.data.command : '';
		return [
			{ title: `${command}: ${notFound}${suffix}` },
			{ name: 'robots', content: NOINDEX_CONTENT },
		];
	}
	if (isRouteErrorResponse(error) && error.status === 503) {
		return [
			{ title: `503: service unavailable${suffix}` },
			{ name: 'robots', content: NOINDEX_CONTENT },
		];
	}
	return [{ title: `500: internal error${suffix}` }, { name: 'robots', content: NOINDEX_CONTENT }];
};

export function Layout({ children }: { readonly children: ReactNode }): ReactNode {
	const nonce = useNonce();
	const rootData = useRouteLoaderData<typeof loader>('root');
	const tracking = rootData?.chrome.tracking ?? null;
	return (
		<html lang="en" dir="ltr">
			<head>
				<meta charSet="utf-8" />
				<meta name="viewport" content="width=device-width, initial-scale=1" />
				<meta name="color-scheme" content="dark" />
				<meta name="theme-color" content="#000000" />
				<meta property="csp-nonce" nonce={nonce} suppressHydrationWarning />
				{rootData?.showGate === true ? <InlineScript code={GATE_SCRIPT} /> : null}
				{tracking === null ? null : (
					<InlineScript
						code={TRACKING_SCRIPT}
						data={{
							'data-cookiebot-id': tracking.cookiebotId,
							'data-gtm-id': tracking.gtmContainerId,
						}}
					/>
				)}
				<Meta />
				<Links />
			</head>
			<body>
				<EditableProvider enabled={rootData?.preview === true}>
					<ExperienceProvider
						showGate={rootData?.showGate === true}
						intro={rootData?.intro ?? null}
						labels={rootData?.chrome.labels ?? null}
						name={rootData?.siteName ?? ''}
					>
						<TerminalFrame chrome={rootData?.chrome ?? null} commands={rootData?.commands ?? null}>
							{children}
						</TerminalFrame>
					</ExperienceProvider>
				</EditableProvider>
				{rootData?.visualEditorOrigin == null ? null : (
					<VisualEditing directusUrl={rootData.visualEditorOrigin} />
				)}
				<ScrollRestoration nonce={nonce} />
				<Scripts nonce={nonce} />
			</body>
		</html>
	);
}

export default function App(): ReactNode {
	return <Outlet />;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps): ReactNode {
	const rootData = useRouteLoaderData<typeof loader>('root');
	const location = useLocation();
	const chrome = rootData?.chrome ?? null;

	if (isRouteErrorResponse(error) && error.status === 404 && chrome !== null) {
		const payload = isNotFoundPayload(error.data) ? error.data : null;
		const command = payload?.command ?? unknownCommand(location.pathname);
		return (
			<TerminalPage command={command}>
				<NotFoundOutput
					command={command}
					labels={chrome.labels}
					suggestions={payload?.suggestions ?? []}
				/>
			</TerminalPage>
		);
	}
	if (isRouteErrorResponse(error) && error.status === 503) {
		return (
			<TerminalPage command={unknownCommand(location.pathname)}>
				<UnavailableOutput />
			</TerminalPage>
		);
	}
	return (
		<TerminalPage command={unknownCommand(location.pathname)}>
			<ErrorOutput />
		</TerminalPage>
	);
}
