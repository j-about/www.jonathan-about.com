# Architecture

## Services

| Service                   | Image                                                       | Port | Health                              |
| ------------------------- | ----------------------------------------------------------- | ---- | ----------------------------------- |
| `jonathan-about-db`       | `postgres:18.7-trixie`, pinned by digest                    | 5432 | `pg_isready`                        |
| `jonathan-about-directus` | `apps/directus/Dockerfile`, from `directus/directus:12.7.0` | 8055 | ready marker and `GET /server/ping` |
| `jonathan-about-web`      | `apps/web/Dockerfile`, from `node:26.14.0-slim`             | 3000 | `GET /healthz`                      |

The local stack (`compose.yaml`) and the production deployment run the same images. PostgreSQL
keeps its data in a volume mounted at `/var/lib/postgresql`; Directus keeps uploaded files in a
volume mounted at `/directus/uploads`.

## Repository layout

| Path                         | Content                                                                                   |
| ---------------------------- | ----------------------------------------------------------------------------------------- |
| `apps/directus/Dockerfile`   | Directus image: Studio extensions, startup runtime, hardening settings, health check.     |
| `apps/directus/src/runtime/` | Startup runtime: lock, bootstrap, configuration, seed, service account.                   |
| `apps/directus/src/tools/`   | `sync:pull` (export the configuration) and `types:generate` (content types).              |
| `apps/directus/sync/`        | Versioned configuration in the Environment Sync format.                                   |
| `apps/directus/seed/`        | Content seed and default share image.                                                     |
| `apps/directus/test/`        | Unit tests (`test/unit`) and Docker integration tests (`test/integration`).               |
| `apps/web/`                  | Website: React Router application, Node server, Dockerfile.                               |
| `apps/web/app/server/`       | Server-only modules: environment, Directus, cache, CSP, preview, media, SEO, logs.        |
| `apps/web/test/`             | Unit and component tests (Vitest); `apps/web/e2e/`: browser tests (Playwright).           |
| `packages/shared/`           | Generated content types and the intro timeline, shared by the website and the extensions. |
| `compose.yaml`               | Local stack.                                                                              |

## Directus image

`apps/directus/Dockerfile` has two stages:

1. A Node.js 26.14.0 stage installs the workspace dependencies of `apps/directus` and its
   extensions with the frozen lockfile, builds every extension of `apps/directus/extensions/` and
   assembles the startup runtime with its production dependencies (`pnpm deploy --prod`).
2. The final stage starts from `directus/directus:12.7.0`, pinned by digest. It copies the
   extensions to `/directus/extensions` and the runtime to `/directus/jonathan-about`, and turns
   off the API surfaces the project does not use: GraphQL introspection, WebSockets, MCP, AI,
   OpenAPI, resumable uploads, metrics and CORS. Uploads are limited to JPEG, PNG and WebP of at
   most 5 MB. Directus 12.7.0 has no switch that turns off the GraphQL endpoint itself; without
   introspection and without public permissions it exposes nothing to anonymous requests.

The container runs `node /directus/jonathan-about/src/runtime/start.ts` (Node.js runs the
TypeScript sources directly). The health check passes once the startup has written its ready
marker, `/tmp/directus-startup-complete`, and while Directus answers on `/server/ping`.

## Configuration and seed

Every container start runs the same sequence, in `apps/directus/src/runtime/start.ts`:

1. **Environment.** The variables the runtime needs are validated together; an error names every
   invalid variable, never a value.
2. **Startup lock.** The runtime connects to PostgreSQL and takes a session-level advisory lock
   shared by every container of the project, so that two containers starting at once (a
   start-first release, a restart during a release) run the next steps one after the other.
   The lock is polled every second for at most two minutes: a connection blocked inside
   `pg_advisory_lock` keeps a transaction open, and the Directus migrations that create indexes
   with `CREATE INDEX CONCURRENTLY` wait for every open transaction. PostgreSQL releases the lock
   when the holder disconnects, including when its container dies.
3. **Bootstrap.** `directus bootstrap` installs the system tables on an empty database, creates the
   administrator account from `ADMIN_EMAIL` and `ADMIN_PASSWORD`, and runs the pending migrations.
   On an installed database it only migrates; `ADMIN_PASSWORD` is then not needed.
4. **Service account.** The runtime creates or repairs the `Configuration sync` service account
   (see below) through its own database connection.
5. **Server.** Directus starts through `pm2-runtime`, as in the official image. The runtime waits
   at most two minutes for `GET /server/ping`.
6. **Configuration.** With a token that only exists for this startup, the runtime:
   - compares the live schema with the versioned snapshot (`POST /schema/diff?mode=mirror`) and
     refuses destructive changes unless `DIRECTUS_ALLOW_DESTRUCTIVE_SCHEMA=true` (see below);
   - applies the versioned configuration with Environment Sync in mirror mode
     (`d6s sync push --mode mirror`): schema, roles, policies, permissions, flows, operations,
     presets, settings and translations, so that anything changed in the Studio outside the
     versioned files is reverted; every applied change is logged;
   - injects the settings that differ between environments: the Preview Base URL,
     `${PREVIEW_BASE_URL}/api/preview/${PREVIEW_TOKEN}`, used by the collections' preview links,
     and the Visual Editor URL, the same entry point for the home page (see
     [`decisions/0002-visual-editing.md`](./decisions/0002-visual-editing.md)).
7. **Seed.** Each content unit (a collection, or skill groups with their skills) is imported at most
   once, in one request that Directus runs in one transaction. A marker row in
   `jonathan_about.seed_markers` records it, so content deleted in the Studio never comes back and
   content edited in the Studio is never overwritten; a unit whose table already holds rows is
   marked without being imported. The `site-reader` user is created or updated on every start with
   the token of `SITE_READER_TOKEN`; the administrator account gets the French Studio interface
   once.
8. **Ready.** The lock is released and the ready marker written.

Any failure stops the server and exits with a non-zero status, which makes Docker Swarm roll the
release back. The startup logs one JSON record per line, with the same `level`, `time` and `msg`
keys as the Directus logs (`LOG_STYLE=raw`) and `component: "startup"`; records carry no secret
and no content value.

Timings measured on the local stack are in [`measurements.md`](./measurements.md). The health
check's start period, 300 seconds, covers the longest legitimate startup: two minutes of lock wait,
two minutes of server start, then the configuration and the seed.

### Destructive schema changes

`apps/directus/src/runtime/schema-guard.ts` classifies the entries of the schema diff. A change is
destructive when applying it would drop or alter stored data:

| Kind                 | Diff entry                                                     |
| -------------------- | -------------------------------------------------------------- |
| `drop-collection`    | a collection with a table is deleted                           |
| `drop-field`         | a field with a column is deleted                               |
| `drop-column`        | a field loses its column (it becomes an alias)                 |
| `change-type`        | `type` or `schema.data_type` changes, except from an alias     |
| `shrink-length`      | `schema.max_length` decreases or is set on an unbounded column |
| `shrink-precision`   | `schema.numeric_precision` decreases or is set                 |
| `shrink-scale`       | `schema.numeric_scale` decreases or is set                     |
| `add-not-null`       | `schema.is_nullable` goes from true to false                   |
| `add-unique`         | `schema.is_unique` goes from false to true                     |
| `change-primary-key` | `schema.is_primary_key` changes                                |

Studio-only changes (labels, notes, options, display), added collections and fields, relaxed
constraints and relation changes are applied without confirmation. When destructive changes are
found, the container logs each of them (`Destructive schema change`, with the collection, the field
and the old and new schema values) and refuses to start. A release that intends them sets
`DIRECTUS_ALLOW_DESTRUCTIVE_SCHEMA=true` for that deployment, then the container applies them and
logs each applied change; the variable is set back to `false` afterwards.

### Service account and Studio seats

Environment Sync and the seed use the REST API, which needs an administrator token. The runtime
never signs in with `ADMIN_PASSWORD`. It keeps a dedicated user, `Configuration sync`
(`e0d543a1-5398-407d-8755-a16957039123`), without e-mail, password or role, whose administrator
access comes from the `Configuration sync` policy attached directly to the user. Outside startup
the user is `suspended` and has no token, so it cannot authenticate. During startup the runtime
gives it a fresh random token and the `active` status through SQL, and takes both away in a
`finally` block once the configuration and the seed are done.

The policy is part of the versioned configuration; the user and its access row are not, because
Environment Sync leaves access rows attached to users untouched, in pull and in mirror push alike.

The Core tier allows three Studio seats: active users whose policies grant administrator or Studio
access. Jonathan's administrator account uses one. `site-reader` uses none (its policy grants
neither). The service account counts only while a container starts, which leaves one seat free
even during a start-first release.

## Versioned configuration

The configuration is changed in a local Studio, then exported:

```bash
pnpm --filter @jonathan-about/directus sync:pull
```

`sync:pull` runs `d6s sync pull` against the local Directus (profile `local` of
`apps/directus/sync/directus.config.json`, token in `DIRECTUS_LOCAL_TOKEN`) and then normalises the
files: the media folders file is dropped, because folders are content that Jonathan organises in
the Studio and a mirror push would delete them, and the Preview Base URL and Visual Editor URLs are
removed from the settings, because they are injected at startup. After a schema change,
`pnpm types:generate` regenerates `packages/shared/src/generated/content.ts`.

## Content types

`apps/directus/src/tools/content-types.ts` turns the versioned schema into TypeScript: one interface
per collection, repeater item interfaces, dropdown choices as string unions, relations as the
`@directus/sdk` expects them, and `ContentSchema`, the schema type of the SDK client. The website,
the extensions and the runtime import these types from `@jonathan-about/shared`.

## Website

`apps/web` is the public website: a React Router 8 application in framework mode, rendered on the
server by an Express 5 server on Node.js 26 (see
[`decisions/0001-web-framework.md`](./decisions/0001-web-framework.md)). Every page is complete
HTML without JavaScript; after hydration, page changes happen in the browser without reloading the
document.

### Routes

| Path                            | Answer                                                                     |
| ------------------------------- | -------------------------------------------------------------------------- |
| `/`                             | `whoami`: name, job title, expertise                                       |
| `/skills`                       | skill groups, category first and Matrix alias as a secondary tag           |
| `/projects`, `/projects/<slug>` | project list; project page with its ASCII logo, description and links      |
| `/education`                    | education entries, most recent first                                       |
| `/contact`                      | contact links                                                              |
| `/legal`                        | legal notice, privacy policy and terms of use, each an anchored section    |
| any other path                  | 404 "command not found" with the closest commands                          |
| `/sitemap.xml`, `/robots.txt`   | canonical URLs of every page and project; crawl rules and sitemap location |
| `/media/<id>/<version>`         | share images, proxied from Directus (below)                                |
| `POST /api/revalidate`          | cache invalidation webhook (below)                                         |
| `/api/preview/<token>/<path>`   | preview entry point (below)                                                |
| `/healthz`, `/readyz`           | health endpoints (below)                                                   |

Every page is a terminal window: a skip link, the prompt line `jonathan@about:~$ <command>`, the
output, the menu of the pages marked `show_in_menu` and the status bar, whose labels come from
`site_settings`. The output is a sequence of blocks: every element marked `data-block` is one block,
blocks never nest, and headings (`data-keep-with-next`) stay with the block that follows. The
interactive terminal splits the output into screen-sized pages along these blocks.

### Request flow

1. Express sets the security headers ([`security.md`](./security.md)), starts the request log
   line and compresses the response (Brotli or gzip).
2. `/healthz` and `/readyz` are answered by Express. Files of `build/client` are served by Express;
   hashed files under `/assets/` are cached for a year as `immutable`, the others for an hour.
3. Everything else goes to the React Router request handler. `getLoadContext` creates the
   request's CSP nonce, checks the preview cookie and gives the routes a content reader that
   reads each resource at most once per request.
4. The root route's middleware sets the Content-Security-Policy, `Cache-Control` (documents are
   `private, no-cache`), the preview headers and `Retry-After` on 503 responses.
5. `entry.server.tsx` streams the HTML with `renderToPipeableStream`, with the nonce on every
   inline script. Crawlers get the whole document at once (`onAllReady`).

Server-only code lives in `*.server.ts` modules and in `server/`; the client build refuses to
bundle them. The production build is `build/client` (static files) and `build/server/index.js`, a
bundle of `server/app.ts` that starts the server when Node runs it. `pnpm --filter
@jonathan-about/web dev` runs the same server with Vite in middleware mode.

### Content and cache

The server reads Directus at `DIRECTUS_INTERNAL_URL` with `@directus/sdk`, typed with
`ContentSchema`, and the static token of the read-only `site-reader` user (`DIRECTUS_TOKEN`). Each
request to Directus times out after five seconds. Content is validated before it is cached (see
"Content from Directus" in [`security.md`](./security.md)).

Content is cached in the server's memory, one entry per resource (layout: settings, profile and
pages; skill groups; projects; education; contact links; legal sections), with
stale-while-revalidate semantics:

- an entry younger than five minutes is served as is;
- an older entry is still served, and one background reload starts; a failed reload keeps the old
  entry, so the website stays online while Directus is down;
- after a failed load, no request waits for Directus again for five seconds;
- when nothing is cached and Directus cannot be reached (for example after a restart while
  Directus is down), pages answer with a static 503 page and `Retry-After: 30`.

### Revalidation

The Directus flow "Invalidate website cache" calls `POST /api/revalidate` on every content change,
with `Authorization: Bearer <REVALIDATE_TOKEN>` and the body `{"event": …, "collection": …}`. The
token is compared in constant time; the body is only logged. Every cache entry is marked invalid:
the next request for it waits for a fresh load from Directus, and falls back to the invalid entry
only if that load fails. Answers: 204 on success, 401 with a wrong or missing token, 400 for a body
that is not a JSON object, 413 above 4 KB, 405 for other methods.

### Preview

Directus Live Preview opens `${PREVIEW_BASE_URL}/api/preview/${PREVIEW_TOKEN}/<path>`. With the
right token the website sets a signed, one-hour `ja_preview` cookie and redirects to `/<path>`; a
wrong token is a 404. While the cookie is valid, pages read Directus directly, bypassing the cache,
and are marked `noindex`. The Directus Visual Editor frames the same entry point; in preview mode
the elements carry the attributes it needs (see
[`decisions/0002-visual-editing.md`](./decisions/0002-visual-editing.md)).

### Media

Share images are served at `/media/<file id>/<version>`. The website proxies
`/assets/<id>?key=share` of Directus (the `share` transformation preset, 1200 × 630 JPEG) with the
read token. Only files referenced by served content are known: `site_settings.default_share_image`
and `pages.share_image`; any other ID is a 404. The version is the file's `modified_on` timestamp
(`uploaded_on` when it was never modified) in base 36, so the URL changes with the file and
responses are cached for a year as `immutable`; an outdated version is redirected (307) to the
current URL.

### SEO

Each page has its title and description (`pages`, `projects`, with the `site_settings` defaults),
a canonical URL on `SITE_URL`, Open Graph and X card tags (`twitter:creator` from
`site_settings.x_creator`) and the share image through `/media`. The home page carries JSON-LD for
the `Person` and the `WebSite`. Error pages and preview pages are `noindex`.

### Health, logs and shutdown

- `GET /healthz` answers 200 while the process serves requests; it never calls Directus. The image's
  health check uses it.
- `GET /readyz` answers 200 when Directus answers `GET /server/ping` within two seconds, 503
  otherwise.
- Logs are JSON lines on standard output with the keys of the Directus logs (`level` as a pino
  number, `time`, `msg`) and `component: "web"`: one line per request (method, path without query
  string, status, duration; health checks at debug level), content load failures, revalidations
  and preview starts. They never contain tokens, cookies, IP addresses, user agents, query strings
  or content values.
- The environment is validated at startup (`NODE_ENV`, `PORT`, `SITE_URL`,
  `DIRECTUS_INTERNAL_URL`, `DIRECTUS_PUBLIC_URL`, `DIRECTUS_TOKEN`, `REVALIDATE_TOKEN`,
  `PREVIEW_TOKEN`); every invalid variable is reported by name, never by value, and the process
  exits with status 1. `apps/web/.env.example` documents each variable.
- On `SIGTERM` or `SIGINT` the server stops accepting connections, closes idle keep-alive
  connections, lets running requests finish for up to ten seconds, then exits.

### Image

`apps/web/Dockerfile` has two stages. The build stage installs pnpm 12.26.0 explicitly (Node.js 26
no longer bundles Corepack), installs the website's workspace dependencies with the frozen
lockfile, builds the application and assembles its production dependencies with
`pnpm deploy --prod`. The runtime stage, from the same `node:26.14.0-slim` image pinned by digest,
holds `build/` and the production `node_modules` only, runs as the unprivileged `node` user with
`NODE_ENV=production`, exposes port 3000 and checks `/healthz` with Node's `fetch`. The image
contains no secret; configuration comes from the environment. In `compose.yaml` the service
`jonathan-about-web` starts once Directus is healthy and listens on `127.0.0.1:${WEB_PORT:-3000}`.

### Tests

- `pnpm --filter @jonathan-about/web test` runs the unit tests (cache, environment, Markdown, links,
  CSP, media versions, tokens and preview cookie, SEO, sitemap, content validation) and the
  component tests of the page outputs (Vitest, happy-dom).
- `pnpm --filter @jonathan-about/web test:e2e` runs the browser tests (Playwright) against a
  running Compose stack. They read the stack's environment file (the repository's `.env`, or the
  file named by `E2E_ENV_FILE`) for the ports, the administrator account and the tokens, and drive
  the containers with `docker compose` (project `E2E_COMPOSE_PROJECT` when it is not the default).
  The `stack` project runs last: it stops Directus and restarts the website to test stale content
  and the 503 page, then starts Directus again. `CHROMIUM_EXECUTABLE_PATH` selects a Chromium
  binary; other browsers are added as entries of `BROWSERS` in `apps/web/playwright.config.ts`.
