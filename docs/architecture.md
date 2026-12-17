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

| Path                         | Content                                                                                                                          |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `apps/directus/Dockerfile`   | Directus image: extensions, startup runtime, hardening settings, health check.                                                   |
| `apps/directus/extensions/`  | Studio interfaces `ascii-art` and `intro-preview`, hooks `intro-validation` and `education-order` ([extensions](extensions.md)). |
| `apps/directus/src/runtime/` | Startup runtime: lock, bootstrap, configuration, seed, service account.                                                          |
| `apps/directus/src/tools/`   | `sync:pull` (export the configuration) and `types:generate` (content types).                                                     |
| `apps/directus/sync/`        | Versioned configuration in the Environment Sync format.                                                                          |
| `apps/directus/seed/`        | Content seed and default share image.                                                                                            |
| `apps/directus/test/`        | Tests: `unit`, Docker `integration`, and Studio browser tests in `studio`.                                                       |
| `apps/web/`                  | Website: React application, streaming SSR server on Express, Vite build, Dockerfile.                                             |
| `apps/web/app/server/`       | Server-only modules: site router, loaders, Directus, cache, CSP, preview, media, SEO.                                            |
| `apps/web/test/`             | Unit and component tests (Vitest); `apps/web/e2e/`: browser tests (Playwright).                                                  |
| `apps/web/scripts/`          | Bundle size per page, Lighthouse CI audits, Google's country domains; `apps/web/lighthouse/`: audit settings.                    |
| `packages/shared/`           | Generated content types and the intro timeline, shared by the website and the extensions.                                        |
| `packages/studio/`           | Shared by the Studio extensions: language, terminal face, Rollup plugins, `vue-tsc6`.                                            |
| `compose.yaml`               | Local stack.                                                                                                                     |

## Directus image

`apps/directus/Dockerfile` has two stages:

1. A Node.js 26.14.0 stage installs the workspace dependencies of `apps/directus` and its
   extensions with the frozen lockfile, builds every extension of `apps/directus/extensions/` and
   assembles the startup runtime with its production dependencies (`pnpm deploy --prod`).
2. The final stage starts from `directus/directus:12.7.0`, pinned by digest. It copies the
   extensions to `/directus/extensions` and the runtime to `/directus/jonathan-about`, and turns
   off the API surfaces the project does not use: GraphQL introspection, WebSockets, MCP, AI,
   OpenAPI, resumable uploads, metrics, the `/server/health` endpoint and CORS. Uploads are limited
   to JPEG, PNG and WebP of at most 5 MB. Directus 12.7.0 has no switch that turns off the GraphQL
   endpoint itself; without introspection and without public permissions it exposes nothing to
   anonymous requests. Directus writes no record per HTTP request
   (`LOGGER_HTTP_AUTO_LOGGING=false`), because those records carry the client address, the user
   agent and the query string.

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
   - makes Directus reload its flows: the push writes flows and operations inside one
     transaction, and the reloads Directus triggers during that transaction still read the flows
     from before it, so the runtime sends an update of no flow (`PATCH /flows` with no keys),
     which writes nothing and reloads the committed flows; without it, a flow created by the
     push would only run after the next restart;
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
8. **Ready.** The service account is suspended again (see below), the lock is released and the
   ready marker written.

Any failure stops the server and exits with a non-zero status, which makes Docker Swarm roll the
release back. The startup logs one JSON record per line, with the same `level`, `time` and `msg`
keys as the Directus logs (`LOG_STYLE=raw`) and `component: "startup"`; records carry no secret,
no personal data and no content value. The administrator account is looked up through the
database connection, so `ADMIN_EMAIL` never appears in a request URL.

`directus bootstrap` and `pm2-runtime` run with piped output, which
`apps/directus/src/runtime/process-output.ts` relays line by line to standard output, so that every
line the container writes is one JSON object. The JSON records of Directus pass unchanged. The
messages `pm2-runtime` prints as plain text (`<date>: PM2 log: App [directus:0] online`) become
records with `component: "pm2"`, at the level of the console method PM2 used (`log` and `info` 30,
`warn` 40, `error` 50). Any other line becomes a record with `component: "bootstrap"` or `"server"`,
at level 30 from standard output and 40 from standard error. The records made this way carry the
stream the line came from (`stream: "stdout"` or `"stderr"`).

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
logs each applied change; the variable is removed afterwards.

### Service account and Studio seats

Environment Sync and the seed use the REST API, which needs an administrator token. The runtime
never signs in with `ADMIN_PASSWORD`. It keeps a dedicated user, `Configuration sync`
(`e0d543a1-5398-407d-8755-a16957039123`), without e-mail, password or role, whose administrator
access comes from the `Configuration sync` policy attached directly to the user. Outside startup
the user is `suspended` and has no token, so it cannot authenticate. During startup the runtime
gives it a fresh random token and the `active` status through SQL. Once the configuration and the
seed are done or have failed (a `finally` block), the account suspends itself and revokes its
token through the users API (`PATCH /users/<id>`), the last request made with that token; an SQL
update then makes sure the account is suspended and without token, even when that request failed.

The policy is part of the versioned configuration; the user and its access row are not, because
Environment Sync leaves access rows attached to users untouched, in pull and in mirror push alike.

The Core tier allows three Studio seats: active users whose policies grant administrator or Studio
access. Jonathan's administrator account uses one. `site-reader` uses none (its policy grants
neither). The service account counts only while a container starts, which leaves one seat free
even during a start-first release.

Directus keeps in memory the number of seats it reports on its licence page (`GET /license`). The
licence check of the requests made during a start counts the active service account, and Directus
counts again only after a user update that changes the number of seats and sets an active status or
a role, or after a user is created or deleted, not when a user is merely suspended. The suspension
request therefore also sets the account's role, which stays none, so that the reported number is
back to one when the start ends. Directus drops the number it kept inside the transaction of that
request, just before the commit. Docker Swarm adds a container with a health check to the service's
load balancer and DNS only once the container is healthy, and the image's health check requires the
ready marker, written after the suspension: no request but the runtime's own reaches a starting
container, so none can count the account again in between. With Docker Compose outside Swarm, a
request sent to a restarting container in the milliseconds before that commit could still count it.
When the suspension request fails, the runtime logs a warning, and the page can report two seats
until the next start or a system cache clear. Each container keeps its own number: a container that
serves requests while another one starts can count the other's service account, and reports two
seats until it stops, which a start-first release does once the new container is healthy.

## Versioned configuration

The configuration is changed in a local Studio, then exported:

```bash
pnpm --filter @jonathan-about/directus sync:pull
```

`sync:pull` (`apps/directus/src/tools/sync-pull.ts`) runs `d6s sync pull` against the local
Directus (profile `local` of `apps/directus/sync/directus.config.json`, `http://127.0.0.1:8055`,
token in `DIRECTUS_LOCAL_TOKEN`). `d6s` records that URL as the source of the files
(`data/metadata.json`) and refuses to pull from another URL into them, so the local stack must
publish Directus on port 8055. Before pulling, `sync:pull` stops with a message saying so when
`DIRECTUS_PORT` in the stack's environment file (`.env`, or the file `STACK_ENV_FILE` names) is
another port, or when no Directus answers `/server/ping` at the profile URL
(`apps/directus/src/tools/pull-preflight.ts`).

It then normalises the files (`normalisePulledFiles` in `apps/directus/src/runtime/sync-files.ts`):

- the media folders file is dropped, because folders are content that Jonathan organises in the
  Studio and a mirror push would delete them;
- the Preview Base URL and Visual Editor URLs are removed from the settings, because they are
  injected at startup;
- the records that stand for committed records get back their committed keys
  (`apps/directus/src/runtime/sync-identity.ts`). A pull writes each record with its key in the
  database it reads. Records a push creates keep the key of the files, but the Administrator role
  and policy and the access rows of the Administrator role and the Public policy, which Directus
  creates at installation, have a key of their own in each database, and the database assigns the
  integer keys of permissions and presets in the order the push sends them. A pulled record stands
  for a committed record when both have the same key (except for integer keys), or else the same
  identifying fields, the fields a push matches records by: `name` for roles and policies, `role`,
  `user` and `policy` for access rows, `policy`, `collection` and `action` for permissions, `name`
  and `folder` for flows, `flow` and `key` for operations, `collection`, `bookmark`, `role` and
  `user` for presets, `language` and `key` for translations. The references to the restored keys
  are rewritten, a new integer key that a restored key took gets the next free one, and the
  records are sorted by key as `d6s` sorts them. A pull from a freshly reset stack therefore
  changes no file.

After a schema change, `pnpm types:generate` regenerates
`packages/shared/src/generated/content.ts`.

## Content types

`apps/directus/src/tools/content-types.ts` turns the versioned schema into TypeScript: one interface
per collection, repeater item interfaces, dropdown choices as string unions, relations as the
`@directus/sdk` expects them, and `ContentSchema`, the schema type of the SDK client. The website,
the extensions and the runtime import these types from `@jonathan-about/shared`.

## Website

`apps/web` is the public website: a React 19 application routed by React Router 8 in declarative
mode and rendered on the server by its own streaming SSR server on Express 5 and Node.js 26 (see
[`decisions/0001-web-framework.md`](./decisions/0001-web-framework.md)). Every page is complete HTML
without JavaScript; after hydration, page changes happen in the browser without reloading the
document.

### Routes

| Path                            | Answer                                                                     |
| ------------------------------- | -------------------------------------------------------------------------- |
| `/`                             | `whoami`: name, job title, expertise                                       |
| `/skills`                       | skill groups, category first and Matrix alias as a secondary tag           |
| `/projects`, `/projects/<slug>` | project list; project page with its ASCII logo, description and links      |
| `/education`                    | education entries, in the order of the Studio list                         |
| `/contact`                      | contact links                                                              |
| `/legal`                        | legal notice, privacy policy and terms of use, each an anchored section    |
| any other path                  | 404 "command not found" with the closest commands                          |
| `/sitemap.xml`, `/robots.txt`   | canonical URLs of every page and project; crawl rules and sitemap location |
| `/media/<id>/<version>`         | share images, proxied from Directus (below)                                |
| `/_data/<path>?<search>`        | data of a page as JSON, for client-side navigation (below)                 |
| `POST /api/revalidate`          | cache invalidation webhook (below)                                         |
| `/api/preview/<token>/<path>`   | preview entry point (below)                                                |
| `/healthz`, `/readyz`           | health endpoints (below)                                                   |

Every page is a terminal window: a skip link, the prompt line `jonathan@about:~$ <command>`, the
output, the menu of the pages marked `show_in_menu`, and the console at the bottom with the command
line and the status bar; the labels come from `site_settings`. The output is a sequence of blocks:
every element marked `data-block` is one block, blocks never nest, and headings
(`data-keep-with-next`) stay with the block that follows.

### Interactive terminal

The document (`app/root.tsx`) renders the terminal window once (`TerminalFrame`,
`app/components/Terminal.tsx`) and keeps it across client-side navigation and error pages; each page
renders only its prompt line and output (`TerminalPage`). Without JavaScript every link still works
and the page scrolls as a document.

**Screens.** With scripting, the window is one viewport high (`100dvh`) and the output area takes
the height left between the prompt line and the menu. Once the website's style sheet applies, the
client measures every block and splits the output into screens (`app/lib/screens.ts`,
`app/lib/use-screens.ts`): a screen takes whole blocks while they fit, a heading starts the same
screen as the block after it, and blocks side by side (grid columns) stay together. Each screen is
then laid out as it will be shown, and gives its last group to the next screen when it would scroll
(a margin that collapses through a block, spacing that user styles add). The module script can run
before the style sheet has loaded: the window is then `data-screens="pending"`, and the output is
split, with the screen asked for meanwhile, once the style sheet applies. The blocks of the other
screens are visually hidden, positioned out of the flow but still in the accessibility tree, so a
screen reader reads the whole page; when focus moves to something on another screen, that screen is
shown. The server renders the same layout, so the split moves nothing on the first screen. The
output area is as wide while the client measures as once split, as it never shows a scroll bar
(below). Layout places boxes at fractions of a pixel while the scroll sizes round to whole pixels:
an output area 356.5 px high reads 357, as does content that reaches 357 px, which the browser still
scrolls by half a pixel, and Chromium and Firefox then make the output a Tab stop. The client
therefore takes every measure from the boxes, fractions included, and a screen fits only when its
content, down to the lowest bottom margin of its elements, ends at the bottom of the output area or
above it, without tolerance, so a shown screen never scrolls.

The split is computed again, at the next frame, on every change that can change the fit
(`app/lib/layout-changes.ts`): the size of the window, of the output area or of a shown block; a
font that finishes loading; the content; a style sheet or `style` element added, changed or loaded;
the `class` and `style` attributes of `html`, `body` and the page's elements; and the last block
shown reaching past the bottom of the output area for any other reason. The size changes that
showing a screen causes, and the changes the split itself makes, are ignored. A split shows the
screen of the fragment's target or of `?page` for a new page, the last screen after a command's
output, and otherwise the screen of the focused block, or of the block the visitor last moved to.
When one group of blocks is taller than the output area (zoom of 200 % or more, very small screens,
user text-spacing overrides), splitting stops: the window gets `data-screens="scroll"` and the page
scrolls vertically: a new page scrolls to the fragment's target, a page that leaves its screens to
the element whose screen it showed, and a page split again keeps the block at the top of the window
in place. A split for any change but a new location keeps the focused element on the display if it
was there, in the output or outside it, moved just enough to be inside the window: in place of that
block, or once the page has scrolled to that element (Focus, below). Until the split, the output
area scrolls on its own, so nothing is ever clipped. It shows no scroll bar: a split output does not
overflow, and a scroll bar that a platform draws beside the content would take its width from the
text, which is therefore as wide on every platform while the page is split (36 columns on a 320 px
screen, `SMALLEST_VIEWPORT_COLUMNS`). A page that scrolls as a document has the window's scroll bar,
which takes its width from the text where the platform draws it beside the page: 15 px in Chromium
on Linux, which leave 34 columns on a 320 px screen, where a wider ASCII logo is drawn smaller
([`typography.md`](./typography.md)).

**Start.** Every document runs a nonced inline script in `<head>`, before the stylesheet
(`START_SCRIPT`, `app/lib/start.ts`), which lays the page out as without scripting when the
application cannot start. The application has started once the layout effects of the document's
content have run (`ApplicationStart` sets `window.jaStart.started`), in the commit that hydrates it
and splits its output. A listener on the window, in the capture phase, sees the two failures that
Chromium, Firefox and WebKit report alike: an `error` event at a module script, fired when the
client entry or one of its static imports fails to load (network error, blocked request, error
status, wrong type), and an uncaught error thrown by the code of a module script or of a module the
document preloads (`ErrorEvent.filename`) before the start, while it evaluates or while the
application starts. Errors of other elements and other scripts (Cookiebot, Tag Manager and its tags)
are not the application's. The script also gives up when the application has not started 3 s
(`START_TIMEOUT_MS`) after the window's `load` event, which comes once the client entry has run or
failed. On Lighthouse's mid-range phone, the application started within 0.3 s of that event with the
CPU slowed down four times, as Lighthouse does, and within 1.4 s with it slowed down ten times
(2026-12-17, commit 516da18; [`measurements.md`](./measurements.md#start-of-the-application)), so a
page that is only slow to start is not laid out twice, while a page whose application never starts
scrolls as a document 3 s after it has loaded. When it gives up (`window.jaStart.failed`), the
script marks the window `data-screens="scroll"`: the page is not split into screens and scrolls as a
document, as without scripting, and an ASCII logo that user styles widen scrolls in its box rather
than clip, the box back in the Tab order (below). It then scrolls the fragment's target (`:target`)
to the top of the window, as a browser does on load, or, when the output had been scrolled, the
block at its top; before the window's `load` event, it scrolls once the event has come, when the
stylesheet and the fonts, which move things, have loaded. It keeps focus on the display, by the rule
of Focus (below) that the script applies wherever it moves focus: to the fragment's target if it is
on the display, and otherwise to the first block on the display; either takes focus until it loses
it, or is left without `tabindex` when it cannot take focus (hidden, as the page under the gate is).
Focus on the output, which no longer scrolls and which Firefox, having let Tab focus it, would leave
for the document, moves at once, the element scrolled to the top standing for the target; once the
page has scrolled (or loaded, with nothing to scroll to), focus on an element off the display moves
too. Focus on the document stays there. On a document rendered with the gate, the gate's script
takes this step over while the gate shows (see "Gate and intro" below). If the application starts
after all, it splits the page into screens again as usual, showing the screen of the fragment's
target or of `?page`. The script also keeps focus where it was when the browser clears it as it
scrolls to the fragment's target, which Chromium and WebKit can do once the page has been parsed and
its style sheets have loaded, and Firefox as late as the `load` event, after the visitor may have
moved focus (Tab, a click on a control): Firefox and WebKit before the tasks queued from the `load`
event run, Chromium by the start of its next frame, which can come after the event and after those
tasks. It notes the element that focus leaves for nothing (`focusout` with no `relatedTarget`),
unless the visitor moved it there with Tab out of the page or a pointer pressed away from any
control, the first change of focus in the task of the press; it forgets the element once something
takes focus or a pointer is pressed. In a task queued from the `load` event, and again in a task
queued from the next frame, when nothing has focus and that element is still in the document, focus
goes back to it without scrolling, unless it is on a hidden screen. When it is there, when it no
longer takes focus (a block that took focus only until it lost it), or when it is off the display
once it has focus (the page has scrolled away from it to the target, as from the skip link at the
top of a page that scrolls), focus moves on to the target if it is on the display, and otherwise to
the first block on the display, as after Back and Forward (Focus, below). It never moves focus away
from an element that had it.

**Focus.** Focus stays on something the visitor can see, and never falls back to the document
(`app/lib/focus.ts`). When a screen change hides the focused element (a command printed from a
button of the log, a resize or a zoom, fonts or styles that change the split, Page Down from a link
of the output), focus moves to the first block of the screen shown, which takes focus until it loses
it (`tabindex="-1"`), so that Tab goes on from there. A completion candidate, which disappears once
chosen, hands focus back to the command field. A button of the log whose command empties the output
(`clear`) or the log (the page shown, opened again) first hands focus to the main area, as a page
change does. A link to a fragment (the contents of `/legal`), also to the fragment the address
already names, moves focus to its target once its screen is shown or it is scrolled into view, and
the target takes focus until it loses it: the browser would otherwise move focus to the document. A
page loaded at a fragment shows its target and leaves focus where the browser puts it; focus the
browser clears as it scrolls to the target goes back to the element that had it, or, when that
element no longer takes focus or is no longer on the display, to the target or the first block on
the display (Start, above). When the page loaded scrolls instead of being split, it returns to the
place kept for its entry after a reload, or after Back or Forward from another document, and
otherwise scrolls to the fragment's target (Rendering, below); focus on an element that this scroll
takes off the display, such as the skip link at the top of the page, moves to the target if it is on
the display, and otherwise to the first block on the display (`keepFocusedElementOnDisplay`). Until
the first split, the output scrolls on its own, and Firefox lets Tab focus it; once the page is
split or scrolls, the output no longer does, and focus on it moves to the fragment's target if it is
on the display, and otherwise to the first block on the display (`keepFocusOffOutput`), where the
browser would move it to the document; the start script does the same when it lays the page out as a
document (Start, above). A fragment typed in the address bar, which the browser navigates to itself,
is a new history entry that the router reports as it reports Back and Forward, a pop;
`createdByBrowser` (`app/lib/scroll.ts`) tells it apart, as the entry without a key when `popstate`
reports it, and it is shown as a link to the fragment is, its target focused, where the browser
would move focus to the document. So is the address shown, typed again with its fragment, where
Firefox puts a new entry in place of the one shown without `popstate` (Rendering, below), except in
a Firefox without the Navigation API (before version 147), which tells the page nothing: the target
then does not take focus, and focus stays where Firefox moves it, on the document for an element of
the output; a page split into screens keeps the screen it shows, and on a page that scrolls, Firefox
itself scrolls the target to the top of the window. A fragment that the browser navigates to and
that names nothing in the output (the skip link's, which names the main area, or a fragment typed
that names nothing) shows the screen of the address, or leaves the page at the element named or at
the top: focus that the browser has moved to the element named stays there, and focus that the
visitor cannot see moves as after Back and Forward. Back and Forward within a page, also to the
entry of a fragment typed before, show the screen of the entry or return to its place; focus the
visitor cannot see then (on the document, where some browsers move it, on a hidden screen, off the
display, in the output or outside it, as the command line or a link of the menu below the window)
moves to the fragment's target if it is on the display, and otherwise to the first block on the
display (`keepFocusOnDisplay`); focus the visitor can see (the command line, a button of the status
bar or a link of the menu, while it is on the display) stays where it is. A split for any change but
a new location (zoom, resize, fonts, styles, a command's output) keeps the focused element on the
display if it was there before the change that called for it, in the output or outside it (the skip
link, a link of the menu, the command field, a button of the status bar), as `focusToKeep` tells;
the main area, which holds the output, is left to its blocks. A page split into screens shows the
screen of the focused block, except after a command's output, and has everything outside the output
on the display. When the page scrolls instead, a page that already scrolled holds the focused
element where it was, moved just enough to be inside the window, in place of the block at the top of
the window; a page that leaves its screens first scrolls to the element whose screen it showed
(Screens, above), then just enough to bring the focused element inside the window
(`scrollOnDisplay`). Whether the focused element is on the display is noted (`noteFocus`) after
every split and scroll, after Back and Forward within the page, and whenever focus moves to another
element, but not for a scroll while a split is due, which the change that calls for the split
causes; focus that comes back to the element noted, as browsers give it back when the window is
focused again, keeps the note, which a stay in the back/forward cache keeps too. A page scrolled
away from the focused element keeps its place, and focus on the document stays there.

**ASCII logo.** A project's logo (`app/components/AsciiLogo.tsx`) is drawn as `drawnArt` from
`@jonathan-about/shared/terminal` gives it, without the whitespace at line ends and the blank lines
at its start and end, which the Studio's counters leave out too, and at most the size of the text.
The style sheet shrinks it to the width of the output (its columns counted with `artColumns`, a tab
reaching the next stop every `TAB_SIZE` columns, as the browser draws it) and to the height of the
output area less its heading and the blank line under it (its rows `ASCII_ART_LINE_HEIGHT` times the
font size apart), so the project page fits its screens from the first paint, down to 320x568 on a
touch screen. For the height it never shrinks below half the text size; the page then scrolls. When
user styles widen the columns, heighten the rows or the heading, or when the browser's rounding to
its layout unit (font sizes and advances to 1/60 px in Firefox, line boxes to 1/64 px in Chromium)
leaves the drawing a fraction of a pixel past its room, the client measures the logo before
splitting and gives the style sheet the measured values, then takes room off its width or height
while rounding still leaves it past (`app/lib/art-fit.ts`), so the logo is never clipped and its box
never scrolls by a fraction of a pixel. When the page scrolls instead of being split, the client
fits the width again: a scroll bar beside the document can make the output narrower. Without
scripting, or on a page laid out without the application, nothing measures it: its box, the image
named after the project (`role="img"`), scrolls the art sideways, while the art, hidden from
assistive technologies, neither clips nor scrolls nor takes focus. The server renders the box in the
Tab order (`tabindex="0"`), since WebKit lets the keyboard scroll only a box that takes focus, so
the keyboard reaches and scrolls it in every browser. Once the output is split, the client keeps the
box in the Tab order only while it scrolls (`reachScrollingArt`), and the start script's `showPage`
puts it back there when the page is laid out without the application.

Screens are changed with the status bar's previous and next buttons, Page Up and Page Down, and the
arrow keys when focus is not in a text field. The visible screen is `?page=n` in the address (absent
on the first screen, clamped to the available screens), updated with `history.replaceState`; a
fragment (`/legal#privacy-policy`) shows the screen of its target. Both are read from the location
React Router shows, and the address is left as it is while it names another page: a followed link
changes the address at once, but the page shown changes only once its data has arrived
(`pageAddress`, `app/lib/screens.ts`). The canonical URL and the sitemap never carry `page`, and a
navigation that changes only `page` does not load the page's data again (`dataKey`,
`app/lib/route-data.ts`). Page changes announce the document title in a polite live region. A
screen change asked for with the status bar's previous and next buttons, Page Up, Page Down, the
arrow keys, or a command that opens the page shown (its first screen) announces
`ui_screen_announcement` with the screen's position and the number of screens ("Screen 2 of 5") in
the same region (`goToScreen`, `app/components/Terminal.tsx`). The other screen changes announce
nothing: a screen shown because focus moved into it (Tab, a screen reader, a link to a fragment,
whose target takes focus) is told by the focused element, the last screen shown after a command by
the log that prints its output, and a page split again (resize, zoom, fonts, styles) keeps showing
the focused block, or the block the visitor last moved to.

**Page change.** On a client-side navigation the command of the new prompt line types itself
(20 ms per character, at most 200 ms), then the output prints from the top in 180 ms
(`app/lib/typing.ts`), with a typing tick of the sound engine per character. The new page is in the
DOM from the start: the animation only reveals it with a clip path. A click, tap or key press
completes it at once, and it does not run with reduced motion. Focus moves to the main area unless
it is in the command line, or already there and still on the display once the new page is placed (a
menu link, which a new page that starts at its top can leave below the window, as at 400 % zoom).

**Command line.** The text field of the console (`app/components/CommandLine.tsx`) runs `help`,
`ls`, `cd`, `cat`, `whoami`, `contact`, `legal`, `clear`, `replay` and `sound [on|off]`
(`app/lib/commands.ts`). Tab completes command names and the arguments of `cd`, `cat` and `sound`
and lists the candidates as buttons, whose labels wrap when they are longer than the line, as `cd`
with a project's slug can be in a narrow window; Up and Down browse the commands typed so far, kept
for the life of the document. Commands that open a page navigate like the menu; the others print
below the page's output, after an echo of the prompt, in a log (`role="log"`) that is in the page,
empty, from the first render, and the terminal shows its last screen. `help`, which the button after
the field (labelled `ui_help`) also runs, prints `site_settings.ui_command_help` with each command
as a link to the page it opens typed alone (`cd`, `whoami`, `contact`, `legal`) or as a button that
runs it, and an unknown command prints `<command>: <ui_not_found>`, then `ui_suggestions` and up to
three of the closest commands as links or buttons (edit distance with transpositions, from the whole
line, its first word or its last word, so `skils`, `ls -la` and `cd projets` find their command), or
a `help` button when none is close. `clear` empties the output until the next page. Every command is
also a visible link or button, so typing is never required. In windows narrower than 30em the
console's prompt keeps the working directory only (`~$`), and in windows of 21.25em (340 px) or less
it is hidden, so that the field and the button share a line. The field asks for the width of its
placeholder: a hidden copy of it (`data-placeholder`, drawn by `::after`) sizes the only column of
`.command-field`, which the input fills. The row wraps: when it is narrower than the prompt, the
placeholder and the button, the button moves to the end of the next line, and the field to a line of
its own if the prompt leaves it too little room. The validation of `ui_command_placeholder` allows
at most 24 characters, which fit a line of a 320 px window with WCAG text spacing, so the
placeholder is never cut at the supported sizes.

**Targets.** Every link and button is at least 24 px wide and high, and 44 px on touch screens
(`pointer: coarse`): buttons by their line height, padded to that height when user styles set a
smaller one (WCAG text spacing), and the links of the terminal (lists, running text, the skip link)
and the buttons of the log as inline blocks padded to that height (`app/app.css`). The command field
is as high, and uses a 16 px font at least, so that mobile browsers do not zoom into it. A focused
or hovered link or button is black on the text colour, and a disabled button is dimmed and struck
through.

### Gate and intro

A visitor's first page of a browser session starts with the gate: a black screen with a blinking
block cursor, `[ <ui_gate_connect> ]` (Enter), `<ui_skip_intro>` (Escape) and the sound toggle
(`app/components/Gate.tsx`, `app/lib/experience.tsx`). Whatever the landing page, the page itself
is the server-rendered document underneath:

- The server renders the gate only for browsers without the `ja_intro=seen` session cookie, never
  for crawlers (`isbot`) or in preview mode (`app/server/gate.server.ts`).
- On those documents the inline script of `<head>` goes on with the gate's (`GATE_SCRIPT`,
  `app/lib/gate.ts`), which checks the cookie again before first paint and sets `data-gate` on
  `<html>`; only then does the stylesheet show the gate and hide the terminal
  (`visibility: hidden`), so content never flashes before the gate. Style rules of `<head>`
  (`GATE_STYLE`), which the stylesheet repeats, do the same until the stylesheet has loaded. They
  hide the gate's markup without `data-gate`, so that a gate that does not show is never rendered
  and Tab never reaches its controls. They hide the terminal with `data-gate`, so that Tab before
  the gate's first frame reaches the gate's controls only, and Firefox, which lays out and renders a
  page before its stylesheet has loaded once a script reads the layout, never shows the page under
  the gate. Without JavaScript the attribute is never set and the page shows as it is.
- The connect button has focus from the first frame of the gate, at every address, with or without a
  fragment. The gate's script gives it focus in the first rendering update that has the button (an
  animation frame callback, run again until the button is in the document), before that frame is
  painted, without scrolling and with visible focus (`:focus-visible`), when nothing has focus and
  the visitor has not moved focus before then with Tab or a pointer press
  (`window.jaStart.focusMoved`, which the start script sets): a Tab that focuses a control leaves
  focus there, a click on the gate away from its controls leaves focus on the page, and a key that
  moves no focus (Shift, an arrow, or Tab before the gate is parsed, when the page under it is
  hidden and nothing takes focus) leaves the step to run. The button has no `autofocus`, which the
  browsers apply differently, at an address with a fragment in particular, and which WebKit applies
  at its first frame even over a control the visitor focused before then; React's hydration of the
  gate moves no focus. Browsers also clear focus when they scroll to the fragment's target, which
  takes it from the element that has it then: the button, when that comes after the gate's first
  frame, or the control the visitor moved focus to. Chromium scrolls once parsing has ended and the
  style sheets have loaded, by the start of its next frame at the latest, before that frame's
  animation frame callbacks: at the gate's first frame, before the button takes focus, unless the
  end of the document arrives after that frame (Chromium renders the gate as soon as it is parsed).
  The load event can come before or after that scroll. WebKit scrolls at the end of parsing if the
  style sheets have loaded by then, and otherwise in a task it queues once the last of them has
  loaded. It renders no frame of a page as sparse as the gate, the page under it hidden, until the
  resources that hold its load event have loaded, shortly before or after that event: the style
  sheets, the client entry, and a font once the page lays text out with it, which its preload alone
  does not do. The gate first shows at that frame, with focus on connect. It therefore scrolls
  before that frame and the load event when another of those resources loads well after the style
  sheets; just before or just after that frame, before the load event, when they load together; and
  after that frame and the load event when a style sheet is the last of them to load, well after the
  others, even with a preloaded font still loading. Firefox scrolls as soon as it lays the page out
  with the target parsed, before its first frame; where a script reads the layout before the style
  sheet has loaded, Firefox renders that frame at once, and scrolls only at the end of parsing or,
  when the script read the layout once parsing had ended, at the load event. The start script then
  gives focus back to the element that had it, the button or the control the visitor moved focus to
  (Start, above), in a task queued from the load event, which Firefox and WebKit run after that
  scroll, and again in a task queued from the next frame, which Chromium runs after that scroll when
  the load event comes first.
- Until the application handles the gate, the script stands in for it. It applies the gate's key
  rule (`gateKeyResponse`): Enter connects unless a control has focus, Escape skips, and the
  repeats of a held Enter or Space are cancelled; a focused button handles Enter and Space with its
  own click. It records in `window.jaGate` the connect and skip that the rule calls for and the
  clicks on the gate's buttons (`data-gate-action`: connect, skip, and the sound toggle with the
  state a click turns it to). An event it records or cancels stops there (`preventDefault`,
  `stopImmediatePropagation`): a cancelled `keydown` produces no `keypress` and no click, and the
  application never handles the event a second time. When the provider takes over, in the layout
  effect of hydration, the inline script stops acting and the provider replays the last sound
  choice, then the last connect or skip; its own key handler is in place in the same commit. So one
  Enter connects once and never also presses `Skip intro`, which has focus once the intro starts,
  whether the application starts before the key, while it is down or after it.
- When the application cannot start (see "Start" above) before it has taken the gate over, the
  gate's script lets the visitor through itself: it takes over the start script's step
  (`window.jaStart.onFail`) while the gate shows. From then on (`window.jaGate.failed`), the connect
  or skip recorded before, or the next one (the connect button, `Skip intro`, Enter, Escape), shows
  the page as it is without JavaScript: the script removes `data-gate`, moves focus to the main
  area, as a skip does, lays the page out as the start script does (`showPage`: not split into
  screens, scrolling as a document, at the fragment's target, with the main area focused on the
  display) and sets the session cookie, then leaves every event alone. No intro and no sound play,
  and the sound toggle does nothing, as on a page without JavaScript. Until the visitor acts, the
  gate looks as it did. If the application starts after the 3 s after all, it handles the gate as
  usual; if it starts after the script has shown the page, it finds the page shown, as for a visitor
  who has seen the intro.
- Connecting or skipping sets the session cookie (no expiry, `SameSite=Lax`, `Secure` over HTTPS),
  so the gate shows once per browser session.

Connecting unlocks the sound engine and plays the power-on thump, then starts the intro through the
intro host (`app/lib/intro-host.ts`). The thump and the unlock run in the click or key press handler
itself, where every browser lets audio start (Escape aside); a connect that the gate's script
recorded before the application started is replayed outside it, which Chromium and Firefox allow and
WebKit only within 5 s of the click or key press ([`sound.md`](./sound.md#autoplay)). Everything
else follows:

- **Loading.** The host loads the engine of `@jonathan-about/intro` through an injected loader
  (`INTRO_LOADER`, `app/lib/intro-loader.ts`): a dynamic `import()`, which the client build emits as
  two chunks of their own, `intro-<hash>.js` (the engine) and `three-<hash>.js` (three.js)
  (`codeSplitting` in `vite.config.ts`), outside the scripts every page loads; the server build
  leaves the import out. The gate loads them once it is interactive and the page has loaded (its
  `load` event), when the browser is idle (`requestIdleCallback`, at most 2 s later; a zero-delay
  timeout where the browser has no idle callbacks; `idleAfterLoad`) and at low network priority, or
  when the intro starts if they have not arrived; a failed load is tried again on the next start. A
  page shown without the gate loads them only on `replay`.
- **Low priority.** A document that shows the gate names the two chunks in its document state
  (`introModules`: the engine's entry in the client manifest and its static imports,
  `documentScripts` in `app/server/client-manifest.server.ts`); other documents name none. At idle,
  the host first adds a `<link rel="modulepreload" fetchpriority="low">` with the document's nonce
  for each (`lowPriorityModulePreloader`), then imports the engine. Vite's preload helper, through
  which the import goes, adds a module preload for each chunk the engine needs unless a `<link>` of
  the document already references it, so it adds none and each chunk is fetched once, at low
  priority, without competing with the page's own resources. When the intro starts before the idle
  callback, and on `replay` without the gate, the helper's links fetch them at the default priority.
- **Fonts.** The same idle callback first starts loading the rain and trace faces through the
  document's font set (`fontFaceLoader`: `FontFace.load()` on each face of `document.fonts` whose
  family is one of the host's `faces`, `INTRO_FACE_FAMILIES` in `app/lib/intro-faces.ts`); a start
  that comes first, by an early connect or by `replay`, starts them itself. These are the faces of
  the page's `@font-face` rules: they load while the engine's chunks do, and the engine's own
  `document.fonts.load` then resolves with them without fetching anything. The HTML of the document
  preloads the terminal face only, and the idle callback waits for the `load` event: until the page
  has loaded, WebKit holds the first paint of a page as sparse as the gate while a font it fetches
  is pending.
- **Deferred start.** Creating the engine is one long task (the WebGL context and renderer, the
  first run of the engine's and three.js's code, the layout and the plan: 82 to 298 ms with the CPU
  slowed down four times, [`intro.md`](./intro.md#known-limits)). It never runs in the task of the
  click or key press: the host starts the engine once the engine has arrived and the frame that
  follows the request has been presented, whichever comes last (`afterNextFrame`:
  `requestAnimationFrame`, then a task posted with `scheduler.postTask` at `user-visible` priority,
  or a `MessageChannel` message where `postTask` is missing). The browser first paints the response
  to the interaction: the connect button gone and focus on `Skip intro`. A skip before the engine
  has started ends the session at once and the engine never starts; unmounting cancels the pending
  start. The interaction latencies are in
  [`measurements.md`](./measurements.md#interaction-to-next-paint-of-connect-and-replay).
- **While it plays.** The intro renders into an empty element under `Skip intro` and the sound
  toggle, which stay visible, focusable and above it from the first frame to the last; Escape skips
  too, at any moment, including while the engine loads its fonts and prepares its glyphs. The stage
  and what the engine draws in it are `aria-hidden`, and the terminal underneath is hidden by
  `html[data-gate]` and `inert`. The phases are not announced. A key held down acts once: while the
  gate or the intro shows, the document's key handler (`gateKeyResponse`) cancels the repeated
  `keydown` events of Enter and Space, so the Enter that connected or replayed does not also press
  `Skip intro`, which has focus by then; a new press does.
- **Last phase.** When the engine reports phase 10 (the bloom), the provider sets
  `data-intro-reveal` on `<html>`: the gate's black background turns transparent and the terminal
  becomes visible, still inert, under the intro's layer, whose opacity falls to 0, so the page fades
  in under the light. Only `visibility` changes, so nothing moves.
- **End.** When the engine completes or is skipped, when there is no intro content, or when loading
  or starting fails, the layer is removed with both attributes, the hum starts (unless sound is
  off), focus moves to the main area and the page title is announced, once. A skip unlocks the sound
  engine as connecting does, from the gate as during the intro and when replayed from the gate's
  script, so the hum starts at once when the skip is the visitor's first interaction, unless it is
  Escape, which browsers do not count as one: the hum then starts with the next click, tap or key
  press that the browser counts as an activation ([`sound.md`](./sound.md#autoplay)).
  A page opened while the gate or the intro covers the terminal (browser Back during a replay) is
  neither focused nor announced until then (`TerminalFrame`, `app/components/Terminal.tsx`). With
  reduced motion the engine gets `reducedMotion: true` and plays its 3-second still version; `?fps`
  passes `showFps`.
- **Replay.** `replay` (status bar and command line) plays the intro again over the current page,
  with its sounds, after any number of client-side navigations: the document, the sound engine and
  its audio context stay. Each play creates its own WebGL context and loses it when it ends
  (`forceContextLoss()` after `dispose()` in the engine), so repeated plays never reach the
  browser's limit of live contexts. `replay` does nothing while an intro plays (the terminal is
  inert then); when there is no intro to play the status bar's button is disabled and the command
  prints `replay: <ui_replay_unavailable>`.
- **Content-Security-Policy.** The chunks are imported by the client entry, which carries the nonce,
  so `'strict-dynamic'` lets them run; their `modulepreload` links, the host's on the gate and
  Vite's preload helper's otherwise, carry the nonce of `<meta property="csp-nonce">`. The engine's
  faces are files of the site (`font-src 'self'`), its shaders need no directive, and it sets the
  layer's opacity through the CSSOM (`style.opacity`), which `style-src` does not restrict
  ([`security.md`](./security.md#content-security-policy)).

The intro content comes from `intro_settings` and the profile, resolved on the server
(`app/server/intro.server.ts`): the title is `title_text` or the profile's full name in capitals,
the traced number is `traced_number` or the profile's E.164 phone in display form
(`+33 1 83 64 45 80`: calling code, then the national number in pairs, a single leading digit when
odd, `app/lib/phone.ts`), the dive digit is `dive_digit_index` when it names a digit, or the last
digit, and the timing is `introTimingFromContent` checked by `computeIntroTimeline`. Settings that
cannot make an intro are logged and leave the website without one.

### Sound

The sound engine of `@jonathan-about/sound` is created once per document (`app/lib/sound.ts`), so
the hum survives client-side navigation. Any click, tap or key press unlocks it, a pointer press at
the event that carries the browser's user activation (`pointerdown` for a mouse, `pointerup` for
touch and pen, [`sound.md`](./sound.md#autoplay)), and so do connecting and skipping, also when
replayed from the gate's script; nothing plays before. On a page shown without the gate, the hum is
requested at hydration and starts with the first interaction, so after a reload it resumes on the
next click, tap or key press. Audio is suspended while the tab is hidden, and with reduced motion
only the thump and the hum play. The sound toggle (in the gate and in the status bar, which every
page has, the 503 and 500 pages included) is a button with `aria-pressed`, labelled by `ui_sound`
and followed by a visible `ui_sound_on` or `ui_sound_off`, which the `sound` command also prints; on
a page shown without the layout its labels are those of `app/lib/static-labels.ts`. The choice is
stored in `localStorage` (`ja:sound`, on by default). The server renders the default state and the
client corrects it after hydration.

### Consent and analytics

When `site_settings` holds both a Google Tag Manager container ID and a Cookiebot ID, `<head>`
holds three scripts with the response's nonce (`app/components/TrackingScripts.tsx`, constants in
`app/lib/tracking.ts`), in this order:

1. an inline script that sets the Google Consent Mode v2 defaults (`ad_storage`,
   `analytics_storage`, `ad_user_data` and `ad_personalization` denied, waiting 500 ms for an
   update);
2. Cookiebot's `uc.js`, as Cookiebot's installation instructions give it:
   `<script id="Cookiebot" src="https://consent.cookiebot.com/uc.js" data-cbid="<ID>">`, without
   `async` or `defer`. The parser waits for it, so Cookiebot runs before every script after it, the
   client entry at the end of `<body>` included, whatever its latency;
3. Google's Tag Manager snippet, which reads the container ID from its `data-gtm-id` attribute and
   inserts `gtm.js`.

They are the first scripts of the document that run. Cookiebot updates the consent state when the
visitor decides.

The code guarantees that order, the denied defaults and that the website itself loads no other
third-party script; it does not decide when a tag of the container fires. Tag Manager loads before
the visitor decides and fires a tag on its triggers whatever the consent state unless the tag
requires additional consent: with only their built-in consent checks, Google's tags load and send
cookieless pings while consent is denied (Consent Mode's advanced implementation), and other tags,
custom HTML included, have no check. A tag waits for consent only when the container makes it
require additional consent for the types of its category and fire on Cookiebot's
`cookie_consent_update` event, since Tag Manager checks consent when a trigger fires and not again
later (Consent Mode's basic implementation): settings of the container that `DEPLOYMENT.md` (manual
step 4) asks Jonathan to make and manual step 7 checks.

The page does not hold the tags back itself. With Consent Mode v2 as the specification sets it up
(denied defaults before Tag Manager loads, updates from Cookiebot when the visitor decides), Tag
Manager loads before the decision, as in Google's Consent Mode setup for Tag Manager without a
consent template; only the container knows which consent types each tag needs; and loading `gtm.js`
only after a consent would still fire every tag of the container, statistics and marketing alike,
on a consent given to one category.

While either ID is empty, none of them is rendered and the status bar has no cookie settings button.
The button calls `Cookiebot.renew()`, which reopens the banner; if Cookiebot did not load, it opens
the legal page. The stylesheet restyles Cookiebot's banner as part of the terminal (monospace,
phosphor green on black, square corners, no shadow) and hides Cookiebot's floating widget, which the
status bar replaces.

### Request flow

1. Express sets the security headers ([`security.md`](./security.md)), starts the request log line
   and compresses dynamic responses (Brotli or gzip).
2. `/healthz` and `/readyz` are answered by Express. Files of `build/client` are served by Express
   (`app/server/static.server.ts`). A text file (JavaScript, CSS, SVG, JSON, text, XML) is sent as
   the Brotli (quality 11) or gzip (level 9) variant the build wrote next to it, chosen by
   `Accept-Encoding` with Brotli first, with `Vary: Accept-Encoding`; the compression middleware
   never compresses it again. The variant files are never served under their own names
   (`/assets/….js.br`): such requests go on to the site router. Hashed files under `/assets/` are
   cached for a year as `immutable`, the others for an hour.
3. Everything else goes to the site router (`app/server/site.server.ts`), which creates the
   request's scope (`app/server/scope.server.ts`): the CSP nonce, the preview cookie check and a
   content reader that reads each resource at most once per request. The scope is passed explicitly
   to the loaders and handlers.
4. The site router dispatches each request once, on the path of its URL with the dot segments
   resolved; a request target that is not a path gets 400. The resource endpoints
   (`/api/revalidate`, `/api/preview/…`, `/media/…`, `/sitemap.xml`, `/robots.txt`) have a route
   table of their own, matched like the pages with `matchFirstRoute` (`app/lib/route-match.ts`,
   around React Router's `matchRoutes`): case-insensitive, a trailing slash allowed, parameters
   decoded. A path with a segment that does not percent-decode never reaches `matchRoutes`, which
   would write it on standard error. When it has the shape of an endpoint with parameters, its
   segments that do not decode taken as parameter values (`/media/%/1`, `/api/preview/<token>/%`,
   `matchRouteShape`), it gets that endpoint's plain-text 404, the answer to an unknown file or a
   wrong token; any other (`/%`, `/skills%zz`) matches no page and gets the 404 "command not found"
   result of an unknown path. The handlers take a Web `Request` and return a `Response`
   (`app/server/resources.server.ts`, through `app/server/web-adapter.server.ts`). A response body
   is streamed to the client; when the client goes away first, the rest of the body is cancelled and
   nothing is logged, while a body that fails is logged as `Request failed`.
5. Other methods than `GET` and `HEAD` get 405 with `Allow: GET, HEAD`. `GET /_data/<path>?<search>`
   (the prefix in any letter case) answers the data of a location (see "Data" below); any other
   request gets the document of its location.
6. One function sets the Content-Security-Policy, `Cache-Control` (`private, no-cache` unless the
   handler set one), the preview headers and `Retry-After` on 503 responses, for documents, data and
   resource responses alike (`app/server/response-headers.server.ts`).
7. An error that reaches Express's error handler is answered with a plain-text 500 and logged as
   `Unhandled request error`, unless it carries a 4xx status (a request Express cannot handle): it
   is then answered with that status and logged as a request only (`server/app.ts`).

Server-only code lives in `app/server/` and in `*.server.ts` modules; a Vite plugin
(`vite-plugins/server-only.ts`) fails the client build when client code imports one of them
(type-only imports are erased and allowed). The production build (`vite build`, `vite.config.ts`)
writes `build/client` (static files, hashed under `assets/`, the Vite manifest in
`.vite/manifest.json`, the licences of the bundled npm packages in `licenses.txt`, served at
`/licenses.txt` (`vite-plugins/licenses.ts`), and the `.br` and `.gz` variants) and
`build/server/index.js`, a bundle of `server/app.ts` that inlines the workspace packages, leaves
npm dependencies external and starts the server when Node runs it.
`pnpm --filter @jonathan-about/web dev` (`server/dev.ts`) runs the same server with Vite in
middleware mode: Vite serves the client modules with React Fast Refresh, its hot update WebSocket
shares the server's port, and the site router is loaded again through Vite for each request, so
edits apply without a restart.

### Rendering

React Router (declarative mode) routes the pages: one route table (`app/routes.ts`) is matched with
`matchFirstRoute` (`app/lib/route-match.ts`) to load the data of a location on the server, and again
by `PageRoutes` (`app/pages.tsx`) to render the page of that match, on the server and in the client.

1. The data of the location is loaded first (see "Data" below), so the status of the document (200,
   404, 503 or 500) and its headers are known when the stream starts.
2. `app/entry.server.tsx` renders the document (`app/root.tsx`) inside `StaticRouter` with
   `renderToPipeableStream`, the request's nonce (React's `nonce` option and `NonceProvider`) and
   the client entry of the Vite manifest as bootstrap module, preloaded with its static imports
   (`<link rel="modulepreload">`). Browsers get the shell as soon as it is ready; crawlers (`isbot`)
   get the whole document at once (`onAllReady`). Completed content is never held back as a hidden
   segment revealed by a script, so the HTML reads in document order. A `HEAD` request gets the
   status and the headers only.
3. Rendering stops after five seconds, or as soon as the client goes away. Render errors are logged,
   except for abandoned requests. A document that fails to render before its response starts, in its
   head or in its page, is rendered again as the 500 page, with the same layout and not indexed; if
   that fails too, the answer is a plain-text 500. An error once the response has started is logged
   as `Streaming render failed`, and the browser renders that part of the document itself.
4. `<head>` is rendered by the document itself (`app/root.tsx`). React writes the charset and
   viewport `<meta>` first, then the module preloads of the client entry, then the metadata of the
   page (`app/lib/head.ts`, rendered by `app/components/Meta.tsx`; see "SEO" below), the font
   preload of the terminal face and the icon, then the remaining children in place: the JSON-LD, the
   nonced tracking scripts, the nonced start script (with the gate's on a first visit), the gate's
   style rules on a first visit, and the stylesheet.
5. The end of `<body>` holds the data the document was rendered with, in a JSON data block
   (`<script type="application/json" id="ja-route-data">`), with the state of the document request:
   whether the gate is shown, whether the request is in preview mode, and the origin of the Visual
   Editor.
6. `app/entry.client.tsx` reads that block and hydrates the document inside `BrowserRouter`. The
   content of `<body>` is one Suspense boundary, so it hydrates in one pass.

After hydration, links and commands navigate on the client: `BrowserRouter` updates the location in
a transition, and the current page stays on screen until the data of the next one has arrived. A
link of the output to a fragment of the output does too (`app/lib/fragment-links.ts`): followed by
the browser, it would create a history entry that the router learns of only from `popstate`, as it
learns of Back and Forward, and Firefox reports no change for a link to the fragment the address
already names. On the client each gets an entry with a key of its own, and a link to the address
shown replaces its entry, as the browser does. A page that fails to render shows the 500 output
inside the terminal (`app/components/PageErrorBoundary.tsx`) until the next location. The scroll
position of each history entry is recorded under the entry's key and kept in `sessionStorage`
(`app/lib/scroll.ts`): back and forward return to it; other locations start at their hash target or
at the top. An entry shown while its page is split into screens, as high as the window, has no
position, since its address names its screen: the terminal forgets it each time it splits the page
(`forgetPosition`), the location the document is loaded at included, and only a later scroll where
the page scrolls, or the document hidden then, records one again; shown again where the page scrolls
without one, it starts at its hash target or at the top. The location the document is loaded at is
placed by the terminal's first layout, once the page is as tall as its content
(`app/lib/use-screens.ts`): a page that scrolls returns to the position kept for its entry when the
document is loaded into that entry again, by a reload or by Back or Forward from another document
(Navigation Timing's `reload` and `back_forward` types), and otherwise starts at its hash target or
at the top; a page split into screens shows the screen of its address. A document that the browser
restores from its back/forward cache (`pageshow` with `persisted`) is not loaded again: it is the
page as it was left, its location, screens and place included, and the listener of `pageshow` only
turns the browser's own restoration off again. A size change of the window while it was hidden
splits it again as any resize does, and a page that then leaves its screens scrolls to the element
whose screen it showed, at the top of the window: the focused element of the output, or else the
anchor of the screen shown (the fragment's target or the first block of the `?page` screen for a new
page, the last block after a command's output, the first block of the screen moved to), then just
enough to bring focus that was on the display, in the output or outside it (a link of the menu),
inside the window (Focus, above). When the application cannot start, the start script lays the page
out as a document and scrolls it to its hash target (Start, above), while the browser's own
restoration, on again since the previous document was hidden, may return it to its place before or
after: depending on the browser and on whether the client entry fails to load or the application has
not started within `START_TIMEOUT_MS` of `load`, the page then starts at its place, at its hash
target or at the top, and focus follows the start script's rule. The browser's own scroll
restoration (`history.scrollRestoration`) is off while the document is shown, and on again when it
is hidden, so that leaving the site restores as usual; it is turned off on each entry that
`popstate` reports too, since WebKit gives an entry it creates for a fragment a restoration of its
own, which would take the page back to the fragment after Back or Forward had returned it to its
place. React Router reads an entry whose state has no key as `default`: before the router starts,
the entry the document is loaded in gets a key of its own when its state has none, and so does each
entry the browser creates afterwards (a fragment typed in the address bar, a link it follows) as
`popstate` reports it, in a listener added before the router's, which notes the key it gives until
the next `popstate`: the entry the browser has just created (`createdByBrowser`), where an entry
reached again with Back or Forward has its key already. The address shown, loaded again with its
fragment, is typed again in the address bar or is the address of a link that the browser follows
(the skip link pressed again). For the address typed again, Chromium adds an entry, which `popstate`
reports, and WebKit loads the document again into the entry (Navigation Timing's `navigate` type,
which starts at the fragment's target); for the link, both replace the entry shown with one that
keeps its state, which `popstate` reports as an entry reached again. Firefox replaces the entry
shown with one without state for both, and does not report it. Where the browser has the Navigation
API (Firefox 147 and later), a listener of `currententrychange` reports an entry put in place of the
one shown, at the same address with a fragment and without a key, with `popstate`, as a new entry is
reported: in a task queued as the entry changes, which runs once the browser is done with the
navigation (it has scrolled to the fragment's target and moved focus), unless the entry has its key
by then, `popstate` having reported it. The replacements the application makes all leave a key in
the entry's state, and are never reported: the router's, for a link to the address shown (a link of
the contents followed by `useFragmentLinks`, a link of the menu or the status bar), give the entry a
new key, the pager's (`?page`) keep the key of the entry shown, and `keyHistoryEntry` gives one to
an entry without it. In an earlier Firefox, nothing tells the page: the router keeps showing the
location of the entry replaced, the terminal neither shows nor focuses the fragment's target (where
the page scrolls, Firefox itself scrolls it to the top of the window), focus stays where Firefox
moves it, on the document for an element of the output, and Back or Forward to the entry later is
taken for a new fragment typed, which starts at its target rather than at its place. No two
documents share a position, and each such entry is a new location. When its fragment names an
element of the output, the terminal shows and focuses that element; when it names nothing in the
output, as the skip link's, which names the main area, the page shows the screen of its address, or
starts at the element named or at the top, and focus stays where the browser leaves it, on the main
area for the skip link, unless the visitor cannot see it (Focus, above).

### Data

The layout loader (labels, menu, tracking IDs, intro, commands of the command line) and the loader
of the matched page (`app/server/loaders.server.ts`) run in parallel (`app/server/route.server.ts`).
Without the layout, the location shows the 503 page (content unavailable) or the 500 page, in a
terminal without menu and command line whose skip link, screen announcements and status bar use the
fixed English labels of `app/lib/static-labels.ts`, as the text of these pages is fixed. Otherwise
an unknown project or a missing page row is the 404 result, with the closest commands as
suggestions, unavailable content is the 503 result, and any other error is the 500 result, logged.

`GET /_data/<path>?<search>` answers `{"layout": …, "page": …}` for any path of the website, with
the status its document would have, `Retry-After: 30` on 503, `X-Robots-Tag: noindex` and the
non-document policy; `robots.txt` disallows `/_data/`. The browser keeps the data in a small store
(`app/lib/data-store.ts`) keyed by the path and the search parameters without `page`, since
`?page=n` only selects a screen (`dataKey`, `app/lib/route-data.ts`). The data of the first location
is read from the data block, synchronously; the data of a new location is fetched once, and the page
components read it with React's `use()` (`app/lib/route-data-context.tsx`). Once a location is
shown, every other entry is dropped, so a later visit loads fresh data. A network failure, or an
answer that is not route data, shows the 500 output for that location; a result without layout keeps
the terminal of the last one.

### Content and cache

The server reads Directus at `DIRECTUS_INTERNAL_URL` with `@directus/sdk`, typed with
`ContentSchema`, and the static token of the read-only `site-reader` user (`DIRECTUS_TOKEN`). Each
request to Directus times out after five seconds. Content is validated before it is cached (see
"Content from Directus" in [`security.md`](./security.md)).

Content is cached in the server's memory, one entry per resource (layout: settings, profile,
pages and intro settings; skill groups; projects; education; contact links; legal sections), with
stale-while-revalidate semantics:

- an entry younger than five minutes is served as is;
- an older entry is still served, and one background reload starts; a failed reload keeps the old
  entry, so the website stays online while Directus is down;
- after a failed load, no request waits for Directus again for five seconds;
- when nothing is cached and Directus cannot be reached (for example after a restart while
  Directus is down), pages answer with a static 503 page and `Retry-After: 30`.

### Revalidation

The Directus cache invalidation flow calls `POST /api/revalidate` on every content change,
with `Authorization: Bearer <REVALIDATE_TOKEN>` and the body `{"event": …, "collection": …}`. The
token is compared in constant time; the body is only logged. Every cache entry is marked invalid:
the next request for it waits for a fresh load from Directus, and falls back to the invalid entry
only if that load fails. Answers: 204 on success, 401 with a wrong or missing token, 400 for a body
that is not a JSON object, 413 above 4 KB, 405 for other methods.

### Preview

Directus Live Preview opens `${PREVIEW_BASE_URL}/api/preview/${PREVIEW_TOKEN}/<path>`. With the
right token the website sets a signed, one-hour `ja_preview` cookie and redirects to `/<path>`; a
wrong token is a 404. While the cookie is valid, pages read Directus directly, bypassing the cache,
and are marked `noindex`; documents and data responses are `private, no-store`. The Directus
Visual Editor frames the same entry point; in preview mode the elements carry the attributes it
needs, and after a save the website loads the data of the location again, layout included, and
renders it in place (see [`decisions/0002-visual-editing.md`](./decisions/0002-visual-editing.md)).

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
  string, status, duration), content load failures, revalidations and preview starts. The server
  writes from the `info` level up; the health checks `/healthz` and `/readyz` are logged at debug
  level, so they write no line. Logs never contain tokens, cookies, IP addresses, user agents, query
  strings or content values.
- The environment is validated at startup (`NODE_ENV`, `PORT`, `SITE_URL`,
  `DIRECTUS_INTERNAL_URL`, `DIRECTUS_PUBLIC_URL`, `DIRECTUS_TOKEN`, `REVALIDATE_TOKEN`,
  `PREVIEW_TOKEN`); every invalid variable is reported by name, never by value, and the process
  exits with status 1. `apps/web/.env.example` documents each variable.
- On `SIGTERM` or `SIGINT` the server stops accepting connections, closes idle keep-alive
  connections, lets running requests finish for up to ten seconds, then exits.

### Image

`apps/web/Dockerfile` has two stages. The build stage installs pnpm 12.29.0 explicitly (Node.js 26
no longer bundles Corepack), installs the website's workspace dependencies with the frozen lockfile,
builds the application and assembles its production dependencies with `pnpm deploy --prod`. The
runtime stage, from the same `node:26.14.0-slim` image pinned by digest, holds `build/` and the
production `node_modules` only, without npm and npx (removed from the base image, so that the image
ships no package manager), runs as the unprivileged `node` user with `NODE_ENV=production`, exposes
port 3000 and checks `/healthz` with Node's `fetch`. The image contains no secret; configuration
comes from the environment. In `compose.yaml` the service `jonathan-about-web` starts once Directus
is healthy and listens on `127.0.0.1:${WEB_PORT:-3000}`.

### Tests

- `pnpm --filter @jonathan-about/web test` runs the unit tests (cache, environment, Markdown, links,
  CSP and the copy of Google's country domains, media versions, tokens and preview cookie, SEO,
  sitemap, content validation, commands and completion, screens (their address, and a screen that
  overflows once laid out), the focus rule, links to a fragment of the output, page change, intro
  content, intro host with a fake engine and a fake frame scheduler (idle prefetch, deferred start,
  skip and unmount before it), the inline script of `<head>` (the failures of the application it
  sees, its delay, the layout and the scroll it gives a page whose application cannot start, focus
  left where it is on the display, and moved without scrolling, when that layout leaves it on the
  output or off the display, to the fragment's target, the block kept at the top or the first block
  on the display, focus given back without scrolling to the element that had it when the browser
  clears it as the page loads, unless the visitor moved it, or to the fragment's target or the first
  block on the display when that element is not on it or no longer takes focus, left without
  `tabindex` when it cannot take focus either, the start the application marks; the gate's key rule
  and queue, connect focused at its first frame after a key that moves no focus (a Tab that finds
  nothing to focus included) but not once Tab or a pointer press has moved focus, the page it shows
  when the application cannot start, and the gate's style rules, which hide the gate unless it shows
  and the page under it while it does), route data and its JSON data block, the client data store,
  history entry keys (also of the entries the browser creates, told apart from entries reached again
  with Back or Forward, those it created included, and of an entry that Firefox puts in place of the
  one shown without `popstate`, reported once as a new entry through the Navigation API when the
  browser is done, unless `popstate` has reported it, and not for the application's own
  replacements, another address, an address without a fragment, a new entry, or once the listeners
  are removed) and the browser's scroll restoration turned off on each entry, the place of the
  location a document is loaded at left to the terminal's first layout, the position kept for it
  after a reload or Back or Forward from another document only, the position of the last scroll kept
  as the document is hidden unless the terminal has forgotten it since, and none once the terminal
  has split the page of an entry into screens, the first location shown included, route matching
  (paths that do not percent-decode), the site router with its data endpoint (told from documents
  after dot segments resolve), documents (including pages that fail to render) and resource
  endpoints (paths that do not decode, cookies, `HEAD`, bodies abandoned by the client or failing),
  the document renderer (render errors before and after the response starts, crawlers, the timeout,
  clients that go away), the error handler of the web application, the logged paths (no secret
  wherever a path puts it, nothing after the preview prefix, nothing written on the console),
  precompressed static files, the server-only import guard, the sound controller (audio unlocked at
  the pointer event that activates the page, `pointerdown` for a mouse and `pointerup` for a touch
  or a pen, and on every key press)) and the component tests of the page outputs, the terminal and
  the gate, hydrated without moving focus (Vitest, happy-dom).
- `pnpm --filter @jonathan-about/web test:e2e` runs the browser tests (Playwright) against a
  running Compose stack. They read the stack's environment file (the repository's `.env`, or the
  file named by `E2E_ENV_FILE`) for the ports, the administrator account and the tokens, and drive
  the containers with `docker compose` (project `E2E_COMPOSE_PROJECT` when it is not the default,
  files `E2E_COMPOSE_FILE` when they are not `compose.yaml` alone). The tests start with the
  session cookie that marks the intro as seen, except those of the gate, and fail on any uncaught
  error of a page that they do not expect (`pageErrors`, `e2e/support/fixtures.ts`). Before acting
  on a page that a link or a command opens, they wait until its prompt line shows, not only its
  address (`expectPageShown`, `e2e/support/terminal.ts`): the address changes at once, the page once
  its data has arrived, and a command typed meanwhile runs on the page still shown.
- Browser matrix (`apps/web/playwright.config.ts`): Chromium, Firefox and WebKit, each on a 1280x800
  desktop and on a phone (Pixel 7 for Chromium and Firefox, iPhone 15 for WebKit; Firefox has no
  mobile mode, so its phone project has the Pixel 7's viewport, scale and touch screen only). Every
  functional test runs in all six projects, except those the list below names for some browsers or
  for the touch screens only, unless `E2E_BROWSERS` limits the browser projects to those installed
  (`chromium,chromium-mobile` in CI), and `CHROMIUM_EXECUTABLE_PATH` selects a Chromium binary.
  `pnpm --filter @jonathan-about/web test:e2e:container` (`e2e/container.sh`) runs the four Firefox
  and WebKit projects in `mcr.microsoft.com/playwright:v1.65.2-noble` (pinned by digest), on the
  host's network against the same stack, with PulseAudio on a null sink so that Firefox can start
  an audio context, and as the user of the host (`scripts/playwright-audio.sh`), who keeps owning
  the test results.
- The functional tests cover the pages and HTTP answers (with the security headers, and every origin
  of Google's guide in the policy of a document), preview and revalidation, the gate (once per
  session, Enter, Escape, clicks on each of its buttons and keys before the application runs, Enter
  and Space on connect with the client entry held and released before the key, while it is down or
  after it, and, in Chromium, between its `keydown` and its `keypress`, the page under the gate
  hidden from its first frame, also in Firefox when a script reads the layout before the stylesheet
  has loaded, connect focused with visible focus (its outline) from the first frame at `/` and at
  a fragment of `/legal`, with nothing held, with the stylesheet loading last and with the body
  held, the page not scrolled, and before the application runs, and once the page has loaded,
  also at the fragment after a key that moves no focus pressed before that frame; before that
  frame, a Tab focusing connect at `/` and at the fragment, Tab, Tab focusing `Skip intro`,
  Shift+Tab the sound toggle and a click away from the controls leaving focus on the page at `/`,
  and Tab, Shift+Tab and that click at the fragment with the stylesheet loading last, which WebKit
  scrolls to only after the load event and that frame, focus kept there once the page has loaded,
  no `tabindex` left behind (these in Chromium and WebKit, the stylesheet held, and the client
  entry unless the stylesheet loads last, which hold that frame there; Firefox handles a key
  or a click only once it has laid the page out, which before the stylesheet has loaded it does
  only when a script reads the layout, as the DOM snapshots of a trace do before each action,
  and then runs that frame at its next rendering update, which no test can hold until the input
  comes; without such a script it drops the input), a Tab pressed before the gate is parsed, which
  finds nothing to focus, at `/` and at a fragment of `/legal`, leaving connect focused once the
  page has loaded (in Firefox too, the page laid out before the key), focus that Tab, a key that
  moves no focus or a click on a control left before the page had loaded kept where it was once it
  has, the intro played by a click on connect then, and focus left on the page by a click on the
  gate away from its controls, and Escape or the end of the intro there showing the section, focus
  on the main area, crawlers and no JavaScript, the intro's faces loaded at idle, rendering while
  they are on their way; without the application: the page shown by `Skip intro`, Escape, the
  connect button and Enter on it when the client entry fails to load, by a click or Escape taken
  before it fails, when it throws and when it does not start, with the cookie set, focus on the main
  area and no intro; that page scrolling as a document with Page Down and opening at its fragment's
  target; the application taking it over when it starts after all), a page without the gate whose
  application cannot start (`e2e/start.spec.ts`: a client entry that fails to load, throws or never
  starts, on `/skills` and at a fragment of `/legal`, the 404 page, and a document rendered with the
  gate whose session cookie came meanwhile: the page scrolling as a document at its top or at its
  fragment's target, focus left on the document, Page Down from the main area, axe, no CSP
  violation; the block at the top of an output scrolled before the failure kept at the top of the
  window; focus that two Tabs moved before a client entry failed to load or never started kept on
  the display of `/legal` and of a fragment of it at 1280x800 and 640x360, and the next Tab going on
  from there; an ASCII logo widened by text spacing scrolling whole in its box, axe, Tab reaching
  the box and the arrow keys scrolling it, also without JavaScript, Tab never stopping on its hidden
  art, and no Tab stop on the box once the application fits the logo; the application taking the
  page over when it starts after all; a normal load with no layout and no request of the script's
  own), the intro (`e2e/intro.spec.ts`: played under `Skip intro`, which ends it at any moment, even
  before the engine has arrived, as Escape does while its fonts load; a held Enter connecting once,
  its repeats not pressing `Skip intro`; the still version with reduced motion, and its name at
  320x568 with every letter inside the window, in reading order, on one line without text spacing
  and wrapped with it; Canvas 2D without WebGL; nothing drawn and audio suspended while the tab is
  hidden; the chunks loaded at idle on the gate and only by `replay` elsewhere; no CSP violation),
  `replay` (status bar and command line, after client-side navigation, without a document request,
  played once by a held Enter, a page opened under the intro announced once when it ends, each
  play's WebGL context released), the page change (at most 400 ms, completed by a click or a key,
  none with reduced motion; focus kept on the menu link followed, or moved to the main area when the
  new page leaves that link below the window at 400 % zoom), screens (every page at 320x568,
  390x844, 768x1024, 1280x800, 1920x1080 and 1280x800 at 200 % zoom, with no clipped block and no
  scrolling inside a screen; `?page`; keys; focus moving to another screen; fragments, also when the
  page scrolls; resizing, a page that scrolls keeping its place; text spacing applied after load at
  the same six sizes; the command field as wide as its placeholder and the `[ help ]` button inside
  the window at the same six sizes, with and without text spacing; the style sheet applied after the
  script; the output of commands; every screen of every page at 320x568, with and without text
  spacing, ending within the output area to the fraction of a pixel, Tab reaching neither the output
  nor a logo, each logo drawn within its box; the ASCII logo at 320x568, without layout shift in
  Chromium, which reports it, whole under text spacing, on its screen with a mouse and on a page
  that scrolls on the touch screens, and of `SMALLEST_VIEWPORT_COLUMNS` columns drawn at the text
  size there, one column more smaller), the labels at the longest values Directus accepts
  (`e2e/labels.spec.ts`: the gate's connect label and controls, the menu, the `[ help ]` button and
  the status bar, its cookie settings button shown with fake tracking IDs and both services stubbed,
  at 320x568, with and without text spacing, each whole inside its button and the window, on one
  line without text spacing, the gate's connect label beside its cursor, nothing scrolling
  sideways), reflow (`e2e/reflow.spec.ts`: every page at 320x568 under text spacing, laid out by the
  application, without it when it cannot start and without JavaScript, with classic scroll bars in
  desktop Chromium, nothing scrolling sideways or passing the edges of the main area and the
  console; an ASCII logo of `SMALLEST_VIEWPORT_COLUMNS` columns drawn at the text size on a page
  split into screens, which shows no scroll bar, and drawn whole on a page that scrolls as a
  document because the application cannot start, smaller beside a classic scroll bar), focus kept on
  the screen shown (`e2e/focus.spec.ts`: a button of the log, resize, zoom, text spacing, Page Down;
  the main area after the log's `clear`; the focused link on the display when zooming up to 400 %,
  also a link of the menu, the help button and the command field from the last screen of `/` and of
  `/legal`, a link of the menu that focus comes back to before the split and the command
  field after the output of a command on a page that scrolls, and the place of a
  page scrolled away from it; the target of a link of the contents of `/legal` at 1280x800, at
  320x568 and when the page scrolls, also for the link the address names and for one link after
  another, focus on the display after Back and Forward, to the entry of a link or of a fragment
  typed in the address bar when the page scrolls, with no scroll restoration of the browser's own on
  that entry, also Back from another page, and between the entries of a link and of a fragment typed
  after it, each returned to its place, and on the section of the entry's fragment or on the first
  block shown when the page is split, focus off the display outside the output, on a link of the
  menu, moved by Back to the section of the entry when the page scrolls, Back to the entry of a
  fragment typed again in the address bar returned to its place, fragments typed in the address bar
  one after another at 1280x800, at 320x568 and when the page scrolls, their section shown and
  focused on the display, the next Tab going on from there, and focus on the display after Back to
  the first, focus the visitor can see (the command line, a link of the menu) left where it is by
  Forward to a typed fragment's entry when the page is split, where the browser leaves it there, the
  address shown typed again with its fragment at 1280x800 and at 320x568 after Page Up, and when the
  page scrolls after focus has moved further down, its section shown, at the top of the window when
  the page scrolls, and focused, the next Tab going on from there, an entry added by Chromium and
  none by Firefox, and WebKit loading the page again, focus left to the browser, a fragment typed
  that names nothing in the output, then typed again, focus kept on the display at 1280x800, at
  320x568 and when the page scrolls, the skip link, pressed once and again, focusing the main area
  on the display at the same sizes, the screen of the address kept, no entry added by the second
  press, and focus on the display after Back, a reload and Back from another document returning a
  page that scrolls to its place, also at a typed fragment, and to the section of a fragment's entry
  left while the page was split, Back after a link of the menu to an entry split as the document was
  loaded into it, or by a resize at the top of the page, starting at its section or at its top, and
  focus left to the browser on a page loaded at a fragment, and kept on the display once that page
  has loaded where Tab moved it before, or on its section when the page scrolls away from it, also
  when the page is laid out before it has loaded (after three Tabs at 1280x800 and 320x568 when it
  is split), and kept on the display once the page is split or scrolls where Tab moved it before,
  the output itself included where Firefox lets Tab focus it), the back/forward cache
  (`e2e/back-forward-cache.spec.ts`, in desktop Chromium only, in its new headless mode (the
  `chromium` channel) unless `CHROMIUM_EXECUTABLE_PATH` names a binary, since Playwright's Firefox
  and WebKit, and the headless shell it launches by default for Chromium, keep no page in it, and
  since, under Playwright's touch emulation, Chromium evicts the page from it at times and lays out
  a page it restores for a fine pointer: Back from another document to `/legal` left split on a
  later screen, at a fragment or not, shown as it was left, and, the window resized meanwhile to a
  size where it scrolls, starting at the block of the screen it showed, and, left on its last screen
  or scrolling with focus on a link of the menu, keeping that link on the display), the command line
  (the log in the page before the first command, focus back in the field after a completion
  candidate), sound (no audio context before an interaction, one context across pages, suspended
  while hidden, the stored preference, the hum resumed after a reload by the next click or key and,
  on the touch screens of the phone projects, by the first tap on the page or on a menu link, with
  nothing run in the page before the tap, the hum running after `Skip intro` or Escape before and
  after the application starts, the power-on thump of a double click on connect, and no context when
  skipping with sound off), consent with fake IDs set through the Directus API and both services
  stubbed with Playwright routing, keyboard use, target sizes (`e2e/targets.spec.ts`: every link,
  button and field of every screen of every page, the 404 page and the log, 24 px with a mouse at
  320x568 and 1280x800, 44 px on touch screens, also under WCAG text spacing), the colours of focus
  and of disabled buttons, and axe-core (WCAG 2.0, 2.1 and 2.2 A and AA rules and best practices) on
  every page, the 404 page, the gate, the intro and the transcript. The accessibility design and the
  manual checks with screen readers are in [`accessibility.md`](./accessibility.md).
- `screenshots` captures every page and the gate at 1280x800 and 390x844, and every screen of every
  page at 320x568, in Chromium at scale 1, into `E2E_SCREENSHOT_DIR`.
- The `stack` project runs last, in Chromium: it stops Directus and restarts the website to test
  stale content and the 503 page (with axe at 1280x800 and 390x844, and its status bar's sound
  toggle, which stops the hum), both laid out as a document when their client entry fails, then
  starts Directus again. Then `e2e/stack/logs.spec.ts` sends both services requests that carry a
  probe client address and user agent, and the administrator's e-mail address in a sign-in, a
  password reset request, a user search and a query string, and checks that the standard output of
  each container, after the whole run, holds JSON objects only and none of these values, and that
  its standard error is empty.

### Performance

- `pnpm --filter @jonathan-about/web bundle-size` (`scripts/bundle-size.ts`), after a build, sums
  for each page of the route table the Brotli (quality 11) and gzip (level 9) sizes of the
  JavaScript loaded with the document: the client entry of the Vite manifest and every chunk it
  imports statically, transitively, each file compressed on its own. It fails when a page is over
  100 kB of Brotli-compressed JavaScript. Modules loaded on demand (visual editing in the preview,
  the intro engine and three.js) are not counted. The CI `checks` job builds the website and runs it
  after the unit tests.
- `pnpm --filter @jonathan-about/web lighthouse [base URL]` (`scripts/lighthouse.sh`) runs
  Lighthouse CI (`@lhci/cli`) on an emulated phone with Lighthouse's default mobile throttling
  (simulated slow 4G: 150 ms round trip, 1.6 Mbit/s, CPU slowed down 4 times): every page of the
  sitemap with the intro marked as seen (`lighthouse/content.json`), then the gate
  (`lighthouse/gate.json`). Each page runs three times and the median run must reach a score of at
  least 95 in performance, accessibility, best practices and SEO, a largest contentful paint under 2
  s, a cumulative layout shift under 0.05 and a total blocking time under 200 ms, the lab proxy for
  interaction to next paint. On content pages the script transfer size must not exceed 100,000 bytes
  (`resource-summary:script:size`); `lighthouse/gate.json` has no such assertion, as the gate loads
  the intro engine and three.js at idle. The user agent is a phone's without the Lighthouse token,
  so the website serves the gate and streams as to visitors. Reports stay in `.lighthouseci/`;
  nothing is uploaded.
- Results are in [`measurements.md`](./measurements.md#website).
