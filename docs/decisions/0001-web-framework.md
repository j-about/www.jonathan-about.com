# 0001. Web framework of the website

- Status: accepted
- Scope: `apps/web`

## Context

The website is a server-rendered terminal. Every page must be complete HTML without JavaScript, for
crawlers and for the first paint, and the browser then takes over: an intro with WebGL and Web
Audio, a command line and page-by-page output. The interactive part only works if moving between
pages after hydration keeps the same document, so that the `AudioContext` and the WebGL context
survive.

Content pages ship at most 100 kB (100,000 bytes) of compressed first-party JavaScript, framework
included. The intro code and Three.js (fetched at idle priority), Google Tag Manager and Cookiebot
are outside that budget. React and `react-dom/client` alone take about 58 kB of it, so the framework
decides whether the website's own code fits.

## Requirements

| Requirement                       | Why it matters here                                                                                                                |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| React 19.3.1 as a peer            | React comes from the workspace catalog, so that the website, the intro and the tests all run one React.                            |
| Streamed SSR                      | The document is written to the response as React renders it, once the data is loaded, so its status and headers are known.         |
| Client navigation after hydration | Page changes must not reload the document (Web Audio, WebGL).                                                                      |
| Node 26 in Docker                 | The image is a plain Node server behind the reverse proxy, built from the pinned `node:26.14.0-slim` image.                        |
| Stable release                    | Pre-releases and 0.x versions are not allowed.                                                                                     |
| CSP nonces                        | The Content-Security-Policy allows scripts by per-request nonce with `'strict-dynamic'`; every inline script must carry the nonce. |
| Response header control           | Security headers, `Cache-Control`, `X-Robots-Tag` and `Retry-After` are set per response.                                          |
| Resource routes                   | `sitemap.xml`, `robots.txt`, the media proxy, the revalidation webhook and the preview entry point are plain HTTP endpoints.       |
| JavaScript budget                 | At most 100 kB of Brotli-compressed JavaScript per content page, framework included, enforced by Lighthouse CI.                    |

## Candidates

- **React Router 8.5.3** (dist-tag `latest`), in each of its three modes: framework mode (Vite
  plugin, route modules, `ServerRouter`, `HydratedRouter`), data mode (`createStaticHandler`,
  `StaticRouterProvider`, `createBrowserRouter`) and declarative mode (`StaticRouter`,
  `BrowserRouter`, `<Routes>`), the last two with the application's own SSR server.
- **TanStack Start 1.170.1** (React), which pins `@tanstack/react-router` 1.171.0.
- **Vike 0.4.271** with `vike-react` 0.6.33.
- **Astro 7.4.14** with `@astrojs/react` 7.1.9 and `@astrojs/node` 11.1.15.
- **Next.js 16.5.1**, App Router.
- **Waku**, published as 0.x pre-releases only.

## Measurement method

The same minimal two-page application was built with each candidate: `/` and `/about`, each with a
heading, a paragraph filled with data loaded on the server ("hello from the server" and the path), a
client-side link to the other page and its own title. React and `react-dom` were pinned to 19.3.1
(one copy of each, checked with `npm ls`); React Router was built with Vite 8.4.1, the others with
the Vite release they require (8.4.2). Each was a production build, served by Express 5.3.0 or by
the candidate's own Node server, and loaded in headless Chromium 158 from navigation start until the
network was idle.

Every script response from the application's origin was counted, each file compressed on its own
with Brotli quality 11 and gzip level 9; inline scripts of the HTML document were compressed the
same way and added. Each candidate also passed the navigation check: after hydration a click on the
link made no document request, a marker set on `window` before the click survived, and the heading,
paragraph and title changed to the other page.

## Floors

The figures are the JavaScript of the empty application, measured on 2026-12-08: the least a page
of the website can load with that candidate.

| Candidate                                 | Brotli (kB) |   gzip (kB) | Within 100 kB     |
| ----------------------------------------- | ----------: | ----------: | ----------------- |
| React Router 8.5.3, framework mode        | 100.5–101.0 | 115.1–115.7 | no                |
| React Router 8.5.3, data mode             |        85.9 |        99.1 | yes, 14 kB left   |
| React Router 8.5.3, declarative mode      |        70.8 |        81.7 | yes, 29 kB left   |
| TanStack Start 1.170.1                    |        97.6 |       112.4 | yes, 2.4 kB left  |
| Vike 0.4.271                              |        84.9 |        97.6 | yes, 15 kB left   |
| Astro 7.4.14                              |        66.5 |        76.5 | yes, 33.5 kB left |
| React 19.3.1 and `react-dom/client` alone |        58.1 |        67.4 | (reference)       |

The range of framework mode comes from its inline scripts, which depend on the user agent: crawlers
(and headless Chromium, which `isbot` classifies as one) get the complete document at once, browsers
get the streamed shell and React's boundary runtime. The website's own code (terminal, gate,
screens, command line, sound engine, page outputs) adds about 19 kB of Brotli-compressed JavaScript
to a floor. On 2026-12-10 the website of commit 0a94754 loaded 89.6 kB per page in declarative mode,
18.8 kB over the floor of that mode, and the source map of a build of the same commit puts 19.4 kB
of the file on the website's code. On 2026-12-08 an earlier version of the website, commit 4fd84f2,
built in framework mode, loaded 116.5 kB per page, 15.5 to 16.0 kB over the floor of that mode.

## React Router modes compared

| Mode        | React Router in the bundle (Brotli) | Floor (Brotli) |             With the website (Brotli) | What React Router provides                                                                                                                                                               |
| ----------- | ----------------------------------: | -------------: | ------------------------------------: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| framework   |                        38.0–39.5 kB | 100.5–101.0 kB | 116.5 kB (2026-12-08, commit 4fd84f2) | route modules, loaders and actions, single fetch (`.data` requests), `<Meta>`, `<Links>`, `<Scripts>`, `<ScrollRestoration>`, error boundaries, typegen, resource routes, the Vite build |
| data        |                        25.7–27.1 kB |        85.9 kB |             about 104.7 kB (estimate) | loaders and actions on the server (`createStaticHandler`) and in the browser, hydration data, fetchers, `<ScrollRestoration>`, error elements                                            |
| declarative |                        10.0–11.7 kB |        70.8 kB |  89.6 kB (2026-12-10, commit 0a94754) | matching (`matchRoutes`, `matchPath`), `<Routes>`, `<Link>`, location and navigation hooks, `StaticRouter` and `BrowserRouter`                                                           |

The React Router share comes from source maps of the minimal builds of 2026-12-08, and the website
figures from the previous section; the one of data mode is an estimate, its floor plus the 18.8 kB
the website adds in declarative mode. In all three modes the nonce reaches every script React Router
or React emits: through `<ServerRouter nonce>` in framework mode, `<StaticRouterProvider nonce>` in
data mode, and in declarative mode, where React Router emits no script, through React's own `nonce`
option. All three stream with `renderToPipeableStream` and navigate without reloading the document.

## Decision

React Router 8.5.3 in declarative mode, with the website's own streaming SSR server on Express 5.3.0
(`apps/web/server/app.ts`, `app/server/site.server.ts`, `app/entry.server.tsx`), built with Vite
8.4.1 and `@vitejs/plugin-react`.

It is the only option that meets every requirement with room to spare: it renders with the catalog's
React and its streaming renderer, navigates on the client, runs on Node in the existing image, is a
stable release, and leaves 29 kB of the budget on the empty application. On 2026-12-10 each page of
the website (commit 0a94754) loaded 89.6 kB (Brotli; 103.3 kB gzip); on 2026-12-08 an earlier
version of it (commit 4fd84f2), built in framework mode, loaded 116.5 kB
([`measurements.md`](../measurements.md#javascript-per-page)). The server is ordinary Express code,
so the security headers, health endpoints, static files and graceful shutdown are written and tested
like any Node service, and every script of a document carries the request's nonce.

## Consequences

The website implements what framework mode provided, in small modules of its own:

- **Routes.** One route table of the pages (`app/routes.ts`), matched with `matchRoutes`
  (`app/lib/route-match.ts`) to load the data of a location on the server and to render its page on
  the server and in the client (`app/pages.tsx`).
- **Data loading.** Server-only loaders (`app/server/loaders.server.ts`) of the layout and of each
  page run before rendering, with the request's scope passed explicitly
  (`app/server/scope.server.ts`), so the status and the headers are known when the response starts;
  the document is then written in one pass as React renders it. Missing pages and unavailable
  content are typed results (404 with suggestions, 503), not thrown responses
  (`app/server/route.server.ts`). The document embeds its data in a JSON data block; client-side
  navigation reads the next location's data from `GET /_data/<path>?<search>` through a small store
  read with React's `use()` (`app/lib/data-store.ts`).
- **Head.** The document renders the head of the current page directly: title, description, robots,
  canonical URL, Open Graph and X card tags, JSON-LD (`app/lib/head.ts`, `app/components/Meta.tsx`).
- **SSR.** `renderToPipeableStream` with the nonce, the client entry from Vite's manifest as the
  bootstrap module, `onShellReady` for browsers and `onAllReady` for crawlers, a stream timeout, the
  abort on disconnect, and a second render as the 500 page when the first one fails before the
  response starts (`app/entry.server.tsx`).
- **Scroll.** A hook keeps the scroll position of each history entry, restores it on back and
  forward, and starts other locations at their hash target or the top; the entry a document is
  loaded in gets a key of its own first (`app/lib/scroll.ts`).
- **Error boundary.** A class component shows the 500 output when a page fails to render and resets
  on the next location (`app/components/PageErrorBoundary.tsx`).
- **Resource routes.** A route table of their own, matched with `matchRoutes` like the pages, and a
  small adapter from Express to the Web `Request` and `Response` (`app/server/site.server.ts`,
  `app/server/resources.server.ts`, `app/server/web-adapter.server.ts`).
- **Build.** `vite.config.ts` builds the client (with its manifest) and the server bundle
  `build/server/index.js`; a plugin fails the client build when it would bundle server-only code
  (`vite-plugins/server-only.ts`), and another precompresses the client files with Brotli and gzip
  (`vite-plugins/precompress.ts`).
- **Types.** Route data is typed by the website's own interfaces (`app/lib/route-data.ts`); there is
  no generated route type.
- **Budget.** `pnpm --filter @jonathan-about/web bundle-size` fails over 100 kB per page and runs in
  CI after the unit tests; Lighthouse CI asserts the script transfer size of every content page.

## Rejected options

- **React Router, framework mode.** Its floor alone is over the budget; with the website of
  2026-12-08 (commit 4fd84f2), every page loaded 116.5 kB.
- **React Router, data mode.** It fits when empty but not with the website (about 104.7 kB). Its
  additions over declarative mode, about 15 kB, are loaders and actions in the browser, fetchers and
  scroll restoration, of which the website needs only the last.
- **TanStack Start 1.170.1.** Its floor leaves 2.4 kB of the budget (gzip is already over); its
  first stable release is very recent, and its Node host, Nitro v3, is only published as a release
  candidate (a custom server around its fetch-style entry works, without an official adapter).
- **Vike 0.4.271.** Every package is 0.x, so it is not a stable release. Also, `vike-react` writes
  the `<html>`, `<head>` and `<body>` shell as a string template: the document cannot be a React
  component.
- **Astro 7.4.14.** No CSP nonce support at all: its policy is hash-based only, and its client
  router is documented as unsupported with a policy. React islands are not streamed: each one is
  rendered to completion before it is sent.
- **Next.js 16.5.1.** The App Router does not render with the project's React: Next.js aliases
  `react` and `react-dom` to its own compiled builds, which follow the React canary channel; the
  catalog's 19.3.1 would only be used by the Pages Router. Nonces also require every page to be
  rendered dynamically, with the nonce passed through request headers by `proxy.ts`.
- **Waku.** Published as 0.x pre-releases only.

## Sources

- React Router: declarative mode installation, `StaticRouter`, `BrowserRouter` (location updates
  wrapped in `React.startTransition`), `matchRoutes`, the custom framework guide
  (`docs/start/data/custom.md`) and "Security" (nonces in each mode), from the React Router
  documentation and repository, checked against `react-router` 8.5.3 in `node_modules`.
- React: `renderToPipeableStream` (`nonce`, `bootstrapModules`, `onShellReady`, `onAllReady`,
  `progressiveChunkSize`), `hydrateRoot`, `use`, `preloadModule`.
- Vite: the Environment API (`builder.buildApp`, client and ssr environments), `build.manifest` and
  the backend integration guide, `ssr.noExternal`, middleware mode and `server.ws.server`;
  `@vitejs/plugin-react` (React Refresh preamble for backend integrations).
- Express 5 (`res.sendFile`, `express.static`, path parameters decoded by its router, a malformed
  one failing the request with status 400) and `compression` (responses that already have a
  `Content-Encoding` are not compressed again).
- Next.js: "Content Security Policy" guide (nonces through `proxy.ts`, dynamic rendering,
  `connection()`) and the App Router React import map (`crates/next-core/src/next_import_map.rs`).
- TanStack Start: overview (stable status, streaming), hosting guide (Nitro, custom Node server),
  CSS styling guide (`ssr.nonce`), changelog (first stable release 1.169.0).
- Vike: `vike-react` settings (`stream`, `csp.nonce`) and its HTML shell.
- Astro: `security.csp` (hash-based, client router unsupported), the Node adapter's middleware mode
  and HTML streaming, and the React renderer (`@astrojs/react-renderer`, rendering each island until
  all is ready).
