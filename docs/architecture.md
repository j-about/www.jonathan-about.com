# Architecture

## Services

| Service                   | Image                                                       | Port | Health                              |
| ------------------------- | ----------------------------------------------------------- | ---- | ----------------------------------- |
| `jonathan-about-db`       | `postgres:18.7-trixie`, pinned by digest                    | 5432 | `pg_isready`                        |
| `jonathan-about-directus` | `apps/directus/Dockerfile`, from `directus/directus:12.7.0` | 8055 | ready marker and `GET /server/ping` |

The local stack (`compose.yaml`) and the production deployment run the same images. PostgreSQL
keeps its data in a volume mounted at `/var/lib/postgresql`; Directus keeps uploaded files in a
volume mounted at `/directus/uploads`.

## Repository layout

| Path                         | Content                                                                                   |
| ---------------------------- | ----------------------------------------------------------------------------------------- |
| `apps/directus/Dockerfile`   | Directus image: Studio extensions, startup runtime, hardening settings, health check.     |
| `apps/directus/extensions/`  | Studio extensions `ascii-art` and `intro-preview` ([extensions](extensions.md)).          |
| `apps/directus/src/runtime/` | Startup runtime: lock, bootstrap, configuration, seed, service account.                   |
| `apps/directus/src/tools/`   | `sync:pull` (export the configuration) and `types:generate` (content types).              |
| `apps/directus/sync/`        | Versioned configuration in the Environment Sync format.                                   |
| `apps/directus/seed/`        | Content seed and default share image.                                                     |
| `apps/directus/test/`        | Tests: `unit`, Docker `integration`, and Studio browser tests in `studio`.                |
| `packages/shared/`           | Generated content types and the intro timeline, shared by the website and the extensions. |
| `packages/studio/`           | Shared by the Studio extensions: language, terminal face, Rollup plugins, `vue-tsc6`.     |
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
     `${PREVIEW_BASE_URL}/api/preview/${PREVIEW_TOKEN}`, used by the collections' preview links.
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
