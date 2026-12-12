# Security of the website

This document covers `apps/web`, the public website: its response headers, its
Content-Security-Policy, the secrets it holds and how it treats content from Directus. The
Directus hardening is described in [`architecture.md`](./architecture.md).

## Headers of every response

Set by the Express application (`apps/web/server/app.ts`, values in
`app/server/security-headers.server.ts`) before any route runs:

| Header                      | Value                                                                                 |
| --------------------------- | ------------------------------------------------------------------------------------- |
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains` (two years)                                     |
| `X-Content-Type-Options`    | `nosniff`                                                                             |
| `Referrer-Policy`           | `strict-origin-when-cross-origin`                                                     |
| `Permissions-Policy`        | every listed feature disabled, except `autoplay` and `fullscreen` for the site itself |

`Permissions-Policy` disables `accelerometer`, `browsing-topics`, `camera`, `display-capture`,
`encrypted-media`, `geolocation`, `gyroscope`, `magnetometer`, `microphone`, `midi`, `payment`,
`picture-in-picture`, `publickey-credentials-get`, `screen-wake-lock`, `sync-xhr`, `usb` and
`xr-spatial-tracking`. `autoplay=(self)` keeps the intro's sound possible after the visitor's
gesture; `fullscreen=(self)` is unused today and costs nothing.

Express's `X-Powered-By` header is disabled. Browsers ignore HSTS over plain HTTP, so the header is
harmless on the local stack.

## Content-Security-Policy

Every response carries a policy, set per response:

- **HTML documents** get the document policy below, with a nonce created for that request (16 random
  bytes, base64) with the request's scope (`app/server/scope.server.ts`). The site router
  (`app/server/site.server.ts`) sets it through `app/server/response-headers.server.ts`, which
  builds it with `app/server/csp.server.ts`.
- **Everything else** (static files, the media proxy, `sitemap.xml`, `robots.txt`, the API, health
  endpoints, the route data of `/_data/`) gets
  `default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`.

### Document policy

| Directive         | Sources                                                                                                 |
| ----------------- | ------------------------------------------------------------------------------------------------------- |
| `default-src`     | `'self'`                                                                                                |
| `script-src`      | `'nonce-<nonce>'` `'strict-dynamic'` `https:` `'unsafe-inline'`                                         |
| `style-src`       | `'self'` `'unsafe-inline'`, Tag Manager preview origins                                                 |
| `img-src`         | `'self'`, Cookiebot, Google tag and Tag Manager preview origins, extra origins; `data:` in preview mode |
| `font-src`        | `'self'`, Tag Manager preview origins                                                                   |
| `connect-src`     | `'self'`, Cookiebot and Google tag origins, extra origins                                               |
| `frame-src`       | `'self'`, Cookiebot and Tag Manager origins, extra origins                                              |
| `frame-ancestors` | `DIRECTUS_PUBLIC_URL` only                                                                              |
| `form-action`     | `'self'`                                                                                                |
| `base-uri`        | `'none'`                                                                                                |
| `object-src`      | `'none'`                                                                                                |
| (flag)            | `upgrade-insecure-requests` when `SITE_URL` is HTTPS                                                    |

**Scripts.** Only scripts that carry the response's nonce run. `'strict-dynamic'` extends that trust
to the scripts a trusted script loads: the chunks imported by the nonced bootstrap module, the
scripts Cookiebot's nonced `uc.js` loads, and Google Tag Manager and the tags it loads once the
nonced Tag Manager snippet inserts it. Browsers that support `'strict-dynamic'` ignore `https:` and
`'unsafe-inline'`, which only keep older browsers working. In development (`NODE_ENV=development`)
the policy adds `'unsafe-eval'`, which React uses for its development warnings; Vite's hot update
WebSocket shares the server's port, so `connect-src 'self'` covers it.

**Styles.** `'unsafe-inline'` is needed by the inline `style` attributes React renders (the columns,
rows, row height and tab size of an ASCII logo), by the style rules that hide the gate's markup, and
the page under a gate that shows, until the stylesheet has loaded (`GATE_STYLE`, first visits only),
by Cookiebot's banner and by the Directus Visual Editor overlay. Styles cannot run code.

**Images.** `img-src` has no `data:` source, except in preview mode (the request carries a valid
preview cookie): the Directus Visual Editor's overlay draws the icons of its edit buttons as `data:`
SVG images. Visitors outside preview mode never get it. `font-src` allows `data:` for Tag Manager's
preview mode, which Google lists; the site's own fonts and images are files of its origin (Vite's
`assetsInlineLimit` is 0).

**Frames.** `frame-ancestors` names the Directus Studio alone, so that Live Preview and the Visual
Editor can frame the website and no other site can.

### Third-party origins

Tracking (Cookiebot, and Google Tag Manager with Google Analytics 4) is enabled only when
`site_settings.gtm_container_id` and `site_settings.cookiebot_id` are both set and valid; the
pages then show the cookie settings button. The vendors' origins are in the policy at all times,
so that setting the IDs needs no release.

| Vendor                   | Directive     | Origins                                                                                                                                                                                                                         |
| ------------------------ | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cookiebot                | `connect-src` | `https://consent.cookiebot.com`, `https://consentcdn.cookiebot.com`, `https://consent.cookiebot.eu`, `https://consentcdn.cookiebot.eu`                                                                                          |
| Cookiebot                | `frame-src`   | `https://consentcdn.cookiebot.com`, `https://consentcdn.cookiebot.eu`                                                                                                                                                           |
| Cookiebot                | `img-src`     | `https://imgsct.cookiebot.com`, `https://imgsct.cookiebot.eu`                                                                                                                                                                   |
| Google tag (GTM, GA4)    | `connect-src` | `https://www.googletagmanager.com`, `https://*.google-analytics.com`, `https://*.google.<TLD>` for each domain of `app/server/google-domains.server.ts`, `https://*.g.doubleclick.net`, `https://pagead2.googlesyndication.com` |
| Google tag (GTM, GA4)    | `img-src`     | `https://www.googletagmanager.com`, `https://*.google-analytics.com`, `https://*.google.<TLD>` for each domain of `app/server/google-domains.server.ts`, `https://*.g.doubleclick.net`                                          |
| Google tag (GTM, GA4)    | `frame-src`   | `https://www.googletagmanager.com`                                                                                                                                                                                              |
| Tag Manager preview mode | `style-src`   | `https://www.googletagmanager.com`, `https://tagmanager.google.com`, `https://fonts.googleapis.com`                                                                                                                             |
| Tag Manager preview mode | `img-src`     | `https://ssl.gstatic.com`, `https://www.gstatic.com`                                                                                                                                                                            |
| Tag Manager preview mode | `font-src`    | `https://fonts.gstatic.com`, `data:`                                                                                                                                                                                            |

Sources:

- Cookiebot, developer documentation, "Cookiebot and Content Security Policy": the `.com` and
  `.eu` consent and CDN hosts, the `imgsct` tracking pixel host. `uc.js` carries the response's
  nonce and the scripts it loads are trusted through `'strict-dynamic'`, so they need no
  `script-src` entry.
- Google Tag Platform, "Use Tag Manager with a Content Security Policy" (security guides): the
  nonce-aware Tag Manager snippet, the Google Analytics 4 `img-src`, `connect-src` and `frame-src`
  sources of the guide's table for Google Analytics with its Ads features, among them the Google
  Ads and Google signals hosts (`*.g.doubleclick.net`, `pagead2.googlesyndication.com`), and the
  preview mode hosts. Google lists `frame-src https://www.googletagmanager.com` in that table and
  in its tables for Google Ads, the Google Ads user data beacons and Floodlight, for the frames
  these tags load from that origin; the website's own markup holds no frame. Google lists
  `https://*.google.<TLD>` with a note that each top-level domain of Google is a source of its own,
  since a host source takes `*` only as its leftmost label, and points to its list of these
  domains, https://www.google.com/supported_domains. `app/server/google-domains.server.ts` is a
  copy of that list (`google.com` first) with its address and the day it was downloaded, written
  by `pnpm --filter @jonathan-about/web google-domains` (`scripts/google-domains.ts`), which checks
  that every line is a domain `.google.<TLD>`. A unit test checks that the module is what the
  script writes, and an end-to-end test that the policy of a served document allows every Google
  tag origin of the table.

### Extra origins

`site_settings.csp_extra_origins` adds origins to `connect-src`, `img-src` and `frame-src`, one per
line, for tags added in Tag Manager later. Only HTTPS origins without path, query, wildcard or
keyword are accepted (`https://host` or `https://host:port`, with a dot in the host); any other
line is ignored and logged as a count, never as a value, so that a typing mistake never widens the
policy. Extra origins never reach `script-src`: scripts are trusted only through the nonce.

### Scripts and their nonces

Every script of a document is listed here; the end-to-end tests check that each script that runs
carries the response's nonce (`e2e/http.spec.ts`).

- **The bootstrap module.** React renders the client entry from the Vite manifest as
  `<script type="module" async>` at the end of `<body>`, and a `<link rel="modulepreload">` for it
  and for each of its static imports, all with the nonce (the `nonce` and `bootstrapModules` options
  of `renderToPipeableStream`, `preloadModule`, `app/entry.server.tsx`). Any script React adds while
  streaming carries the nonce too. In development the bootstrap modules are Vite's client and the
  source entry; React Fast Refresh is installed by a module the entry imports, not by an inline
  script.
- **Inline scripts.** Components that render an inline script read the response's nonce with
  `useNonce()` or render it with `<InlineScript code={…} />` (`app/lib/nonce.tsx`). The code of an
  inline script is a constant of the application; content from Directus or from the request never
  goes into one. Values a script needs are passed in `data-` attributes of the script element and
  read from `document.currentScript`, so React escapes them as attribute values. `<head>` holds up
  to three: the Consent Mode defaults and the Tag Manager snippet with the container ID
  (`app/lib/tracking.ts`, only when both tracking IDs are set), which puts its nonce on `gtm.js` so
  that Tag Manager can pass it on to custom HTML tags, and, on every document, the start script
  (`app/lib/start.ts`), followed in the same element by the gate decision (`app/lib/gate.ts`) on
  first visits.
- **Cookiebot.** `<script id="Cookiebot" src="https://consent.cookiebot.com/uc.js" data-cbid="…">`
  with the nonce, between the Consent Mode defaults and the Tag Manager snippet, only when both
  tracking IDs are set (`app/components/TrackingScripts.tsx`).
- **Order.** React writes the charset and viewport `<meta>` first, then the module preloads, then
  the other `<meta>`, `<title>` and `<link>` elements of `<head>`, then its remaining children in
  place: the JSON-LD, the Consent Mode defaults, Cookiebot, the Tag Manager snippet, the start
  script (with the gate decision on first visits), the gate's style rules (first visits only) and
  the stylesheet. Cookiebot has neither `async` nor `defer`, so the parser waits for it: the consent
  defaults and Cookiebot run before every other script of the document, the bootstrap module at the
  end of `<body>` included (`e2e/consent.spec.ts` checks it with a slow Cookiebot).
- **Data blocks.** JSON-LD and the route data are `<script>` elements whose type is not JavaScript
  (below): browsers never run them, so they carry no nonce.

The nonce is also published in `<meta property="csp-nonce">`, where Vite's module preload helper
reads it for the `<link rel="modulepreload">` elements of lazily loaded chunks. Browsers hide nonce
attributes from the DOM, so in the browser `useNonce()` returns nothing; scripts added after
hydration need no nonce, as they are loaded by trusted scripts (`'strict-dynamic'`).

The intro engine and three.js are two such chunks (`intro-<hash>.js`, `three-<hash>.js`), imported
by the client entry at idle on the gate or on `replay`. On the gate the intro host adds their
`<link rel="modulepreload" fetchpriority="low">` itself before the import, with the nonce read the
same way (`app/lib/intro-host.ts`), and Vite's helper adds none; on `replay` without the gate the
helper adds them. While the intro plays, the engine loads its faces from the site's own files
(`font-src 'self'`), compiles its WebGL shaders, which no directive governs, and sets the opacity of
its layer through the CSSOM (`style.opacity`), which `style-src` does not restrict. The browser
tests play it in Chromium, Firefox and WebKit and fail on any CSP violation (`e2e/intro.spec.ts`).

### JSON data blocks

A document holds two kinds of data blocks:

- `<script type="application/ld+json">`: the JSON-LD of the home page (`app/components/Meta.tsx`);
- `<script type="application/json" id="ja-route-data">` at the end of `<body>`: the data the
  document was rendered with (the layout and the content of the page, all of it public) and the
  state of the document request (whether the gate is shown, whether the request is in preview mode,
  the origin of the Visual Editor). It holds no token, cookie or request header.

Both are serialised with `<`, `>`, `&`, U+2028 and U+2029 escaped as `\u` sequences
(`serialiseJsonForScript`, `app/lib/seo.ts`), so content can never close the element or start a
comment in it. The client reads the route data with `JSON.parse` and checks its shape before
hydrating (`parseDocumentPayload`, `app/lib/route-data.ts`); a missing or invalid block is reported,
and the document stays as the server rendered it.

During client-side navigation the same data comes from `GET /_data/<path>?<search>` as
`application/json`, with the non-document policy, `X-Robots-Tag: noindex`,
`Cache-Control: private, no-cache` (`private, no-store` in preview mode), and the status the
document would have. `robots.txt` disallows `/_data/`.

## Secrets

| Variable           | Use                                                               | Handling                                                                                                                        |
| ------------------ | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `DIRECTUS_TOKEN`   | static token of the read-only `site-reader` user                  | sent only to `DIRECTUS_INTERNAL_URL` from the server; never in a page, a URL the browser sees or a log                          |
| `REVALIDATE_TOKEN` | bearer token of `POST /api/revalidate`, sent by the Directus flow | compared in constant time (SHA-256 digests, `timingSafeEqual`); 401 with `WWW-Authenticate` otherwise                           |
| `PREVIEW_TOKEN`    | path segment of `/api/preview/<token>/<path>`                     | compared in constant time; a wrong token is a plain 404; logged paths show `[token]` for it and for what follows `/api/preview` |

The three tokens are 32 random bytes written as 64 lowercase hexadecimal characters. The server
refuses to start when one is missing or malformed and logs the names of the invalid variables, never
their values. It reads them from its environment variables only (`readEnvironment` of
`app/server/environment.server.ts`, called with `process.env` in `server/app.ts`): in production the
variables Dokploy sets, in the local stack the ones `compose.yaml` passes from `.env`, and for
`pnpm dev` the ones Node.js loads from `apps/web/.env` (`--env-file-if-exists`). No file in the
image holds them, and a Docker secret mounted under `/run/secrets` is not read.

## Preview mode

`GET /api/preview/<token>/<path>` with the right token sets the `ja_preview` cookie and redirects
to `/<path>` on the website itself (anything that would leave the origin resolves to a site path).
The cookie:

- holds an expiry time and an HMAC-SHA256 of it keyed with `PREVIEW_TOKEN`, never the token
  itself, so rotating the token ends every preview session;
- is `HttpOnly`, `SameSite=Lax`, `Path=/`, lives one hour (`Max-Age=3600`) and is `Secure` when
  `SITE_URL` is HTTPS.

A request with a valid cookie reads content straight from Directus, bypassing the cache, and is
answered with `Cache-Control: private, no-store`, `X-Robots-Tag: noindex, nofollow`,
`<meta name="robots" content="noindex, nofollow">` and a document policy whose `img-src` adds
`data:` for the Visual Editor's icons. In preview mode only, elements carry the
`data-directus` attributes of the Visual Editor (see
[`decisions/0002-visual-editing.md`](./decisions/0002-visual-editing.md)).

## Content from Directus

Content is untrusted, even though only Jonathan edits it:

- **Links** (`contact_links.url`, `projects.website_url`, `projects.github_url`, links in Markdown)
  are rendered only when their URL uses a scheme allowed for the field (`https:`, `tel:` in E.164,
  `mailto:`; site paths and fragments in Markdown) and contains no whitespace, control character,
  backslash, quote or angle bracket, and no credentials. A site path has no `.` or `..` segment,
  plain or percent-encoded, which the browser would resolve away (`/.//host` is the
  protocol-relative `//host`). `projects.github_url` must be on `github.com`. Anything else
  (`javascript:`, `data:`, protocol-relative URLs, site paths with dot segments) is dropped and
  logged as a warning by collection, item ID and field, never by value
  (`app/server/content.server.ts`, where content is loaded): a contact link leaves its item out
  (`Contact link with an invalid URL ignored`, field `url`), a project keeps its other fields
  (`Project link with an invalid URL ignored`, field `website_url` or `github_url`), and a Markdown
  link keeps only its text (`Markdown links with an invalid URL ignored`, field `description` or
  `body`, with the number of links refused in the field as `rejected`).
- **Markdown** is parsed on the server into a fixed subset (paragraphs, headings, lists, links,
  emphasis, inline code, line breaks) and rendered as React elements. Raw HTML is shown as text,
  images become their alternative text, and no HTML string from content reaches the page.
- **JSON-LD** is serialised with `<`, `>`, `&`, U+2028 and U+2029 escaped, so content can never
  close its script element.
- **Slugs, months, page routes and tracking IDs** are checked against the patterns of the content
  model, and a page's route must be one the website renders. What fails is dropped and logged as a
  warning, never by value: a project with an invalid slug, a legal section with an invalid or
  repeated slug, an education entry with an invalid month and a page with an unknown or repeated
  route are left out and logged by collection and item ID; a tracking ID that is set but invalid
  turns tracking off and is logged by collection, item ID and field
  (`Tracking ID with an invalid format ignored`).

## Media proxy

`/media/<file id>/<version>` serves only files that the served content references
(`site_settings.default_share_image`, `pages.share_image`), through the `share` transformation
preset, with the read token. Any other ID is a 404, so the proxy cannot be used to read other
files. The upstream response is reduced to the image bytes, their type (JPEG, PNG or WebP only)
and length; Directus headers are not forwarded.

## Logs

The server writes JSON lines (`level`, `time`, `msg`, `component: "web"`). Requests are logged with
method, path without query string, status and duration, except the health checks `/healthz` and
`/readyz`, which are logged at debug level, below the `info` level the server writes. Logs never
contain tokens, cookies, IP addresses, user agents, query strings or content values. Every logged
path goes through `loggablePath` (`app/server/log.server.ts`): the request records, the errors of a
request and the target of `Preview mode started`. It compares the segments of the path
percent-decoded and in any letter case, with plain and percent-encoded slashes and backslashes as
separators, and replaces with `[token]`:

- every segment that holds `DIRECTUS_TOKEN`, `REVALIDATE_TOKEN` or `PREVIEW_TOKEN`, wherever the
  path puts it: `/<token>/../api/preview/<token>/x` is logged as `/[token]/../api/preview/[token]`;
- in a path that contains the prefix of the preview entry point, everything after the prefix, so
  that a wrong token is not logged either: `/api/preview/[token]`, `/_data/api/preview/[token]`.
  The prefix is found in every form that the URL parser, the router or a decoder of the path could
  read as `/api/preview/<token>`; its two segments need not be adjacent, since dot segments
  between them resolve away (`/api/x/../preview/[token]`).

React Router never receives a path that does not percent-decode, which it would write on standard
error with the path (see "Request flow" in [`architecture.md`](./architecture.md#request-flow)), so
the server writes nothing there.
