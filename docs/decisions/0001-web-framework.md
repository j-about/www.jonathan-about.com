# 0001. Web framework of the website

- Status: accepted
- Scope: `apps/web`

## Context

The website is a server-rendered terminal. Every page must be complete HTML without JavaScript,
for crawlers and for the first paint, and the browser then takes over: an intro with WebGL and
Web Audio, a command line and page-by-page output. The interactive part only works if moving
between pages after hydration keeps the same document, so that the `AudioContext` and the WebGL
context survive.

The project constraints that a framework has to meet:

| Criterion                         | Why it matters here                                                                                                                |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| React 19.3.1 as a peer            | React comes from the workspace catalog, so that the website, the intro and the tests all run one React.                            |
| Streamed SSR                      | The HTML shell must reach the browser before slow content does.                                                                    |
| Client navigation after hydration | Page changes must not reload the document (Web Audio, WebGL).                                                                      |
| Node 26 in Docker                 | The image is a plain Node server behind the reverse proxy, built from the pinned `node:26.14.0-slim` image.                        |
| Stable release                    | Pre-releases are not allowed.                                                                                                      |
| CSP nonces                        | The Content-Security-Policy allows scripts by per-request nonce with `'strict-dynamic'`; every inline script must carry the nonce. |
| Response header control           | Security headers, `Cache-Control`, `X-Robots-Tag` and `Retry-After` are set per response.                                          |
| Resource routes                   | `sitemap.xml`, `robots.txt`, the media proxy, the revalidation webhook and the preview entry point are plain HTTP endpoints.       |

## Options

### React Router 8.5.3, framework mode

- **React.** `react` and `react-dom` are peer dependencies: the catalog's React 19.3.1 is the one
  that renders.
- **Streaming.** `entry.server.tsx` renders with `renderToPipeableStream`, waiting for
  `onAllReady` only for crawlers.
- **Navigation.** After hydration, links and form submissions fetch route data and render on the
  client; the document is never reloaded.
- **Node.** A Node server is part of the application: `@react-router/express` (or
  `@react-router/node`) turns the server build into a request handler, and `server/app.ts` is
  bundled into `build/server/index.js` by the Vite SSR build.
- **Stable.** Version 8.5.3 is a stable release.
- **CSP nonces.** `<ServerRouter nonce>` and the `nonce` option of `renderToPipeableStream` put the
  nonce on every inline script React Router and React emit (`<Scripts>`, `<ScrollRestoration>`,
  the streamed hydration data); the nonce comes from the request context.
- **Headers.** Middleware sees every response before it is sent and can set any header; the
  custom server sets the rest.
- **Resource routes.** A route module without a component whose loader or action returns a
  `Response` is an HTTP endpoint.

### Next.js 16.5.1, App Router

- **React.** The App Router does not render with the project's React: Next.js aliases `react` and
  `react-dom` to its own compiled builds (`next/dist/compiled/react…`), which follow the React
  canary channel. The catalog's 19.3.1 would only be used by the Pages Router.
- **Streaming, navigation, Node, stable, headers, resource routes.** All met: streaming with
  Suspense, soft navigation, the `standalone` output on Node, route handlers for endpoints and
  `proxy.ts` (formerly middleware) for headers.
- **CSP nonces.** Supported through `proxy.ts`, which writes the policy into the request headers so
  that Next.js reads the nonce back during rendering. Every page that needs the nonce must be
  rendered dynamically (no static optimisation, no ISR), which is acceptable here but couples the
  policy to request header plumbing.

### TanStack Start 1.170.1 (React)

- **React.** `react` and `react-dom` are peer dependencies.
- **Streaming, navigation.** Full-document SSR with streaming; client navigation after
  hydration.
- **Node.** Through Nitro (`node .output/server/index.mjs`) or a custom server around the
  fetch-style server entry; no Node server ships with the framework itself.
- **Stable.** Stable since 1.169.0, a very recent first stable release.
- **CSP nonces.** The router has an `ssr.nonce` option, documented for the head content and
  inlined styles; how the nonce reaches the streamed hydration scripts is not documented.
- **Headers, resource routes.** Server middleware and server routes cover both.

### Waku

Waku is published as 0.x pre-releases only. Pre-releases are not allowed, so it was not evaluated
further.

## Comparison

| Criterion                         | React Router 8.5.3             | Next.js 16.5.1                     | TanStack Start 1.170.1   |
| --------------------------------- | ------------------------------ | ---------------------------------- | ------------------------ |
| React 19.3.1 from the catalog     | yes                            | no (vendored canary React)         | yes                      |
| Streamed SSR                      | yes                            | yes                                | yes                      |
| Client navigation after hydration | yes                            | yes                                | yes                      |
| Node 26 in Docker                 | yes, own server                | yes, `standalone`                  | yes, through Nitro       |
| Stable release                    | yes                            | yes                                | yes, first stable recent |
| CSP nonces                        | documented, all inline scripts | documented, dynamic rendering only | partly documented        |
| Response header control           | middleware, server             | `proxy.ts`, config                 | server middleware        |
| Resource routes                   | yes                            | route handlers                     | server routes            |

## Decision

React Router 8.5.3 in framework mode, with an Express 5 server (`apps/web/server/app.ts`).

It is the only option that meets every criterion without a caveat: it renders with the catalog's
React, its nonce support covers every inline script it emits, and the server is ordinary Express
code, so the security headers, health endpoints, static files and graceful shutdown are written
and tested like any Node service.

## Consequences

- The production entry is `build/server/index.js`, a Vite SSR bundle of `server/app.ts` that
  starts the server when Node runs it; npm dependencies stay external and are installed with
  `pnpm deploy --prod` in the image.
- The nonce is created in `getLoadContext`, stored in the request context, passed to
  `<ServerRouter>` and `renderToPipeableStream`, and exposed to components through
  `NonceProvider` (`app/lib/nonce.tsx`) for any inline script the interactive terminal adds.
- Route modules under `app/routes/` are both the pages and the HTTP endpoints; server-only code
  lives in `*.server.ts` modules, which the client build refuses to bundle.
- Upgrading React Router follows its future flags; version 8 already enables middleware and the
  context provider that this design relies on.

## Sources

- React Router: "Security" (Content-Security-Policy in framework mode), `ServerRouter`,
  "Middleware" (`getLoadContext` with `RouterContextProvider`), `@react-router/express` adapter and
  the custom server entry (`virtual:react-router/server-build`), from the React Router
  documentation and repository.
- Next.js: "Content Security Policy" guide (nonces through `proxy.ts`, dynamic rendering, `connection()`)
  and the App Router React import map (`crates/next-core/src/next_import_map.rs`).
- TanStack Start: overview (stable status, streaming), hosting guide (Nitro, custom Node
  server), CSS styling guide (`ssr.nonce`), changelog (first stable release 1.169.0).
