# Deployment

How `www.jonathan-about.com` runs in production on Dokploy: every concrete value of the deployment
contract, the Dokploy settings to enter, the environment variables, the release flow, the
operations procedures and the manual steps. On concrete values (names, versions, ports, paths,
variable names, health-check and update parameters, volume names) this file is the reference.

## Departures from the contract

Each entry gives the contract text, the value this repository uses and the evidence. Anything not
listed here matches the contract.

| Contract                                                                                                                         | Value used                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| "The settings that switch off every API surface the project does not use (for example GraphQL, WebSockets, MCP)"                 | GraphQL cannot be switched off: `GRAPHQL_INTROSPECTION=false` hides the schema, and since the Public policy grants no permission, `/graphql` answers nothing to anonymous requests. Every other surface that a Directus 12.7.0 variable switches off is off (the "image" rows of [Environment variables](#environment-variables)): WebSockets, MCP, AI, OpenAPI, resumable uploads, metrics, `/server/health` and CORS. The REST API, which the Studio and the website use, and `/server/ping`, which the health checks use, stay on. | `@directus/env` defaults of Directus 12.7.0 define `GRAPHQL_INTROSPECTION` and no variable that disables `/graphql`; an anonymous introspection query on the built image answers `400`. In `@directus/api` 12.7.0, `app.js`, `server.js` and `controllers/server.js` put no other route behind a variable, apart from the Studio (`SERVE_APP`).                                                                                                                                |
| "Dokploy's Swarm settings declare the same check" as the `HEALTHCHECK` of each Dockerfile                                        | The Swarm health check JSON has every field of the `HEALTHCHECK` except `StartInterval`, which Docker takes from the image (2 seconds).                                                                                                                                                                                                                                                                                                                                                                                               | Dokploy validates the field with a strict schema that accepts `Test`, `Interval`, `Timeout`, `StartPeriod` and `Retries` only (DeepWiki, `Dokploy/dokploy`, `HealthCheckSwarmSchema`); Docker fills a missing start interval from the image's check.                                                                                                                                                                                                                           |
| "whose `connect-src`, `img-src` and `frame-src` allow [...] the origins Google documents for Tag Manager and Google Analytics 4" | Every origin Google documents, except `https://*.google.<TLD>` (Google signals, one per country domain of Google), for which `connect-src` and `img-src` name `https://*.google.com` and `https://*.google.fr` only.                                                                                                                                                                                                                                                                                                                  | A host source takes `*` only as its leftmost label (CSP Level 3, `host-source`), so `*.google.<TLD>` means one source per country domain, more than 150 in each of the two directives: at least 6 KB more in the header of every document, more than its Brotli-compressed body (3.3 KB for `/skills` after the intro). These hosts receive only the Google signals beacon; a visitor who reaches Google through another country domain loses that beacon, never page content. |

## Services

One Dokploy project, `jonathan-about`, on Dokploy 0.31.8 or later (the deploy job checks it; see
[Release flow](#release-flow)), with one environment, `production`, and three services of one
replica each. The names below are the names requested at creation; Dokploy may add a suffix to an
`appName`, and a service's internal hostname is its actual `appName`. Wherever this file writes an
internal hostname (`DB_HOST`, `DIRECTUS_INTERNAL_URL`, `REVALIDATE_URL`), use the actual one.

| Name                      | Kind                       | Source                                                   | Internal port | Liveness                            |
| ------------------------- | -------------------------- | -------------------------------------------------------- | ------------- | ----------------------------------- |
| `jonathan-about-db`       | Dokploy-managed PostgreSQL | `postgres:18.7-trixie`                                   | 5432          | managed by Dokploy                  |
| `jonathan-about-directus` | Application, Dockerfile    | `apps/directus/Dockerfile`, build context the repository | 8055          | ready marker and `GET /server/ping` |
| `jonathan-about-web`      | Application, Dockerfile    | `apps/web/Dockerfile`, build context the repository      | 3000          | `GET /healthz`                      |

The website also answers `GET /readyz` (Directus reachable) for monitoring. It is never a
container health check, so a Directus outage never restarts the website.

Create the services in this order: the database, then Directus, then the website. The website's
content cache lives in its process memory and is empty whenever the website starts: its first
requests fill it from Directus, and while Directus does not answer they get the static 503 page with
`Retry-After: 30`. Deploy the website once Directus is healthy, so that its first visitors get
content.

## `jonathan-about-db`

A Dokploy PostgreSQL database:

| Setting           | Value                                                                            |
| ----------------- | -------------------------------------------------------------------------------- |
| Name              | `jonathan-about-db`                                                              |
| Docker image      | `postgres:18.7-trixie`                                                           |
| Database name     | `directus`                                                                       |
| Database user     | `directus`                                                                       |
| Database password | generated by the deployment session; the same value as `DB_PASSWORD` of Directus |
| External port     | none: the database is reachable only on the internal network                     |

PostgreSQL 18 is the most recent major version Directus 12.7.0 supports; the local stack runs the
same image, `postgres:18.7-trixie`, pinned by digest in `compose.yaml`. Dokploy manages its data
volume and its backups.

## `jonathan-about-directus`

### Build

| Setting             | Value                            |
| ------------------- | -------------------------------- |
| Provider            | GitHub                           |
| Repository          | `j-about/www.jonathan-about.com` |
| Branch              | `master`                         |
| Build type          | Dockerfile                       |
| Docker file         | `apps/directus/Dockerfile`       |
| Docker context path | `.`                              |
| Docker build stage  | empty (the final stage)          |
| Autodeploy          | off: GitHub Actions deploys      |

The image is `directus/directus:12.7.0` pinned by digest, with the Directus extensions built in a
Node.js 26.14.0 stage, the startup runtime, the versioned configuration and the seed. Its build
needs no secret and no build argument. At startup, Directus logs the four extensions, the Studio
interfaces `ascii-art` and `intro-preview` and the hooks `intro-validation` and `education-order`
([`docs/extensions.md`](./docs/extensions.md)), as loaded; with `EXTENSIONS_MUST_LOAD`, a container
whose extensions fail to load does not start.

### Environment

The variables are listed in [Environment variables](#environment-variables). The image sets the
hardening variables listed there as "image"; they are not entered in Dokploy.

### Mount

| Type   | Volume name                       | Mount path          |
| ------ | --------------------------------- | ------------------- |
| Volume | `jonathan-about-directus-uploads` | `/directus/uploads` |

### Domains

| Host                          | Path | Container port | HTTPS | Certificate   |
| ----------------------------- | ---- | -------------- | ----- | ------------- |
| `directus.jonathan-about.com` | `/`  | 8055           | on    | Let's Encrypt |

Plus one domain for each alias of [Domains and redirects](#domains-and-redirects), with the same
settings.

### Swarm settings

Health check (durations in nanoseconds). The start period, 300 seconds, covers the longest
legitimate startup: two minutes of waiting for the startup lock while another container starts, two
minutes of server start, then the configuration and the seed. A first boot on an empty database
takes 12 to 15 seconds locally ([`docs/measurements.md`](./docs/measurements.md)).

```json
{
	"Test": [
		"CMD",
		"node",
		"-e",
		"require('node:fs').accessSync('/tmp/directus-startup-complete');fetch('http://127.0.0.1:'+(process.env.PORT||8055)+'/server/ping',{signal:AbortSignal.timeout(4000)}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
	],
	"Interval": 10000000000,
	"Timeout": 5000000000,
	"StartPeriod": 300000000000,
	"Retries": 3
}
```

Update config:

```json
{
	"Parallelism": 1,
	"Delay": 0,
	"FailureAction": "rollback",
	"Monitor": 30000000000,
	"MaxFailureRatio": 0,
	"Order": "start-first"
}
```

Rollback config:

```json
{
	"Parallelism": 1,
	"Delay": 0,
	"FailureAction": "pause",
	"Monitor": 30000000000,
	"MaxFailureRatio": 0,
	"Order": "start-first"
}
```

With `start-first`, Swarm starts the new container while the old one keeps serving, and stops the
old one once the new one is healthy (until then, `docker service ps` shows the new task as
`Starting`). A new container that exits, or is not healthy at the end of the start period, fails the
update, and the rollback removes it while the old container keeps serving: a configuration or seed
that fails ends there, since the container exits before it writes its marker. A container that fails
within the 30-second monitor period also triggers the rollback, but the old container has stopped by
then, and Dokploy names every build of an application `<appName>:latest`, so the image of the
previous release can no longer be started: the rollback starts the new image again. Swarm behaves so
with Docker 29 in Swarm mode, when the service's image tag is moved to a new build as Dokploy moves
it. In both cases Dokploy reports the deployment as `error` ([Release flow](#release-flow)). To
return to the previous release after such a rollback, revert the commit on `master`, and CI deploys
the revert. The startup lock makes the two containers of a release run their configuration and seed
one after the other.

## `jonathan-about-web`

### Build

| Setting             | Value                            |
| ------------------- | -------------------------------- |
| Provider            | GitHub                           |
| Repository          | `j-about/www.jonathan-about.com` |
| Branch              | `master`                         |
| Build type          | Dockerfile                       |
| Docker file         | `apps/web/Dockerfile`            |
| Docker context path | `.`                              |
| Docker build stage  | empty (the final stage)          |
| Autodeploy          | off: GitHub Actions deploys      |

### Environment

See [Environment variables](#environment-variables).

### Mount

None: the content cache lives in the process memory.

### Domains

| Host                     | Path | Container port | HTTPS | Certificate   |
| ------------------------ | ---- | -------------- | ----- | ------------- |
| `www.jonathan-about.com` | `/`  | 3000           | on    | Let's Encrypt |

Plus one domain for each alias of [Domains and redirects](#domains-and-redirects), with the same
settings.

### Swarm settings

Health check:

```json
{
	"Test": [
		"CMD",
		"node",
		"-e",
		"fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz',{signal:AbortSignal.timeout(4000)}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
	],
	"Interval": 10000000000,
	"Timeout": 5000000000,
	"StartPeriod": 30000000000,
	"Retries": 3
}
```

Update config and rollback config: the same JSON objects as for Directus, with the same effect: a
new container that exits or is not healthy within its start period is removed while the old one
keeps serving, and a rollback after the old one has stopped starts the new image again.

## Environment variables

Real values exist only in Dokploy, and locally in the git-ignored `.env` that `scripts/stack.sh`
writes. Each application has a `.env.example` that lists its variables with no real value:
[`apps/directus/.env.example`](./apps/directus/.env.example) and
[`apps/web/.env.example`](./apps/web/.env.example). Secrets generated by the deployment session
are 32 random bytes written as 64 lowercase hexadecimal characters, so that no quoting can alter
them (for example `openssl rand -hex 32`).

"Set by" is one of: **generated** (the deployment session generates the value), **contract** (the
deployment session enters the value shown), **actual hostname** (the deployment session enters the
value with the service's actual `appName`), **Jonathan** (the deployment session leaves the variable
unset; Jonathan sets it when he needs it), or **image** (set by the Dockerfile; not entered in
Dokploy).

### `jonathan-about-directus`

| Variable                                        | Purpose                                                                                  | Value or example                                | Secret | Identical to                             | Set by          |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------- | ------ | ---------------------------------------- | --------------- |
| `SECRET`                                        | Signing secret of access tokens and sessions.                                            | 64 hexadecimal characters                       | yes    |                                          | generated       |
| `PUBLIC_URL`                                    | Public origin of Directus.                                                               | `https://directus.jonathan-about.com`           | no     |                                          | contract        |
| `DB_CLIENT`                                     | Database driver.                                                                         | `pg`                                            | no     |                                          | contract        |
| `DB_HOST`                                       | Internal hostname of the database.                                                       | `jonathan-about-db`                             | no     |                                          | actual hostname |
| `DB_PORT`                                       | Database port.                                                                           | `5432`                                          | no     |                                          | contract        |
| `DB_DATABASE`                                   | Database name.                                                                           | `directus`                                      | no     | database name of `jonathan-about-db`     | contract        |
| `DB_USER`                                       | Database user.                                                                           | `directus`                                      | no     | database user of `jonathan-about-db`     | contract        |
| `DB_PASSWORD`                                   | Database password.                                                                       | 64 hexadecimal characters                       | yes    | database password of `jonathan-about-db` | generated       |
| `ADMIN_EMAIL`                                   | Administrator account created by the first bootstrap.                                    | `contact@jonathan-about.com`                    | no     |                                          | contract        |
| `ADMIN_PASSWORD`                                | Password of that account, read only on an empty database; removed after the first login. | 64 hexadecimal characters                       | yes    |                                          | generated       |
| `IP_TRUST_PROXY`                                | Trusts exactly the one reverse-proxy hop (Traefik) in front of Directus.                 | `1`                                             | no     |                                          | contract        |
| `STORAGE_LOCATIONS`                             | Storage of uploaded files.                                                               | `local`                                         | no     |                                          | contract        |
| `STORAGE_LOCAL_ROOT`                            | Directory of uploaded files: the mounted volume.                                         | `/directus/uploads`                             | no     |                                          | contract        |
| `CONTENT_SECURITY_POLICY_DIRECTIVES__FRAME_SRC` | Lets the Studio frame the website for preview.                                           | `https://www.jonathan-about.com`                | no     | `SITE_URL` of the website                | contract        |
| `PREVIEW_BASE_URL`                              | Origin of the Studio's preview links.                                                    | `https://www.jonathan-about.com`                | no     | `SITE_URL` of the website                | contract        |
| `PREVIEW_TOKEN`                                 | Token of the preview links, `${PREVIEW_BASE_URL}/api/preview/${PREVIEW_TOKEN}/<path>`.   | 64 hexadecimal characters                       | yes    | `PREVIEW_TOKEN` of the website           | generated       |
| `SITE_READER_TOKEN`                             | Static token of the `site-reader` user, created or updated at every start.               | 64 hexadecimal characters                       | yes    | `DIRECTUS_TOKEN` of the website          | generated       |
| `REVALIDATE_URL`                                | Cache invalidation endpoint the flow calls.                                              | `http://jonathan-about-web:3000/api/revalidate` | no     |                                          | actual hostname |
| `REVALIDATE_TOKEN`                              | Bearer token of the cache invalidation calls.                                            | 64 hexadecimal characters                       | yes    | `REVALIDATE_TOKEN` of the website        | generated       |
| `FLOWS_ENV_ALLOW_LIST`                          | Variables the flow may read.                                                             | `REVALIDATE_URL,REVALIDATE_TOKEN`               | no     |                                          | contract        |
| `LICENSE_KEY`                                   | Directus licence key. Unset until the Open Innovation Grant key arrives.                 | unset                                           | yes    |                                          | Jonathan        |
| `DIRECTUS_ALLOW_DESTRUCTIVE_SCHEMA`             | Lets one start apply destructive schema changes (see [Operations](#operations)).         | unset                                           | no     |                                          | Jonathan        |
| `NODE_ENV`                                      | Production mode.                                                                         | `production`                                    | no     |                                          | image           |
| `LOG_STYLE`                                     | One JSON object per log line.                                                            | `raw`                                           | no     |                                          | image           |
| `LOGGER_HTTP_AUTO_LOGGING`                      | No log record per HTTP request: such records carry client addresses and user agents.     | `false`                                         | no     |                                          | image           |
| `EXTENSIONS_PATH`                               | Directory of the Directus extensions.                                                    | `/directus/extensions`                          | no     |                                          | image           |
| `EXTENSIONS_MUST_LOAD`                          | Refuses to start when an extension does not load.                                        | `true`                                          | no     |                                          | image           |
| `EXTENSIONS_AUTO_RELOAD`                        | No extension reload at runtime.                                                          | `false`                                         | no     |                                          | image           |
| `GRAPHQL_INTROSPECTION`                         | Hides the GraphQL schema.                                                                | `false`                                         | no     |                                          | image           |
| `WEBSOCKETS_ENABLED`                            | Switches WebSockets off.                                                                 | `false`                                         | no     |                                          | image           |
| `MCP_ENABLED`                                   | Switches the MCP server off.                                                             | `false`                                         | no     |                                          | image           |
| `MCP_OAUTH_ENABLED`                             | Switches MCP OAuth off.                                                                  | `false`                                         | no     |                                          | image           |
| `AI_ENABLED`                                    | Switches the AI features off.                                                            | `false`                                         | no     |                                          | image           |
| `OPENAPI_ENABLED`                               | Switches the OpenAPI specification endpoint off.                                         | `false`                                         | no     |                                          | image           |
| `TUS_ENABLED`                                   | Switches resumable uploads off.                                                          | `false`                                         | no     |                                          | image           |
| `METRICS_ENABLED`                               | Switches the metrics endpoint off.                                                       | `false`                                         | no     |                                          | image           |
| `HEALTHCHECK_ENABLED`                           | Switches the `/server/health` endpoint off; the health checks use `/server/ping`.        | `false`                                         | no     |                                          | image           |
| `CORS_ENABLED`                                  | Accepts cross-origin requests from no origin.                                            | `false`                                         | no     |                                          | image           |
| `HSTS_ENABLED`                                  | Sends `Strict-Transport-Security`.                                                       | `true`                                          | no     |                                          | image           |
| `SESSION_COOKIE_SECURE`                         | Session cookie over HTTPS only.                                                          | `true`                                          | no     |                                          | image           |
| `REFRESH_TOKEN_COOKIE_SECURE`                   | Refresh token cookie over HTTPS only.                                                    | `true`                                          | no     |                                          | image           |
| `FILES_MIME_TYPE_ALLOW_LIST`                    | File types the Studio accepts.                                                           | `image/jpeg,image/png,image/webp`               | no     |                                          | image           |
| `FILES_MAX_UPLOAD_SIZE`                         | Largest accepted upload.                                                                 | `5mb`                                           | no     |                                          | image           |

Credentials of the configuration and seed: none in the environment. The startup runtime gives the
`Configuration sync` service account (no e-mail, no password, administrator access through its own
policy) a random token that exists only while a container starts, through the database connection,
and suspends the account again afterwards. It takes a Studio seat only during a start; see
[`docs/architecture.md`](./docs/architecture.md#service-account-and-studio-seats). `site-reader`,
authenticated by `SITE_READER_TOKEN`, can read the website collections and files and takes no
Studio seat.

### `jonathan-about-web`

| Variable                | Purpose                                                                  | Value or example                      | Secret | Identical to                    | Set by          |
| ----------------------- | ------------------------------------------------------------------------ | ------------------------------------- | ------ | ------------------------------- | --------------- |
| `NODE_ENV`              | Production mode.                                                         | `production`                          | no     |                                 | contract        |
| `PORT`                  | Port the server listens on.                                              | `3000`                                | no     |                                 | contract        |
| `SITE_URL`              | Canonical origin of the website.                                         | `https://www.jonathan-about.com`      | no     | `PREVIEW_BASE_URL` of Directus  | contract        |
| `DIRECTUS_INTERNAL_URL` | Directus on the internal network, for content, files and readiness.      | `http://jonathan-about-directus:8055` | no     |                                 | actual hostname |
| `DIRECTUS_PUBLIC_URL`   | Public origin of Directus: the only origin allowed to frame the website. | `https://directus.jonathan-about.com` | no     | `PUBLIC_URL` of Directus        | contract        |
| `DIRECTUS_TOKEN`        | Static token of `site-reader`.                                           | 64 hexadecimal characters             | yes    | `SITE_READER_TOKEN` of Directus | generated       |
| `REVALIDATE_TOKEN`      | Bearer token expected on `POST /api/revalidate`.                         | 64 hexadecimal characters             | yes    | `REVALIDATE_TOKEN` of Directus  | generated       |
| `PREVIEW_TOKEN`         | Token expected on `/api/preview/<token>/<path>`.                         | 64 hexadecimal characters             | yes    | `PREVIEW_TOKEN` of Directus     | generated       |

The Google Tag Manager container ID and the Cookiebot ID are content: Jonathan enters them in the
Studio's site settings.

## Domains and redirects

| Service                   | Canonical host                | Aliases                                                                                                                                                                                                                         |
| ------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `jonathan-about-web`      | `www.jonathan-about.com`      | `jonathan-about.com`, `jonathanabout.com`, `www.jonathanabout.com`, `jonathan-about.fr`, `www.jonathan-about.fr`, `jonathanabout.fr`, `www.jonathanabout.fr`                                                                    |
| `jonathan-about-directus` | `directus.jonathan-about.com` | `www.directus.jonathan-about.com`, `directus.jonathanabout.com`, `www.directus.jonathanabout.com`, `directus.jonathan-about.fr`, `www.directus.jonathan-about.fr`, `directus.jonathanabout.fr`, `www.directus.jonathanabout.fr` |

Every host, canonical or alias, is a Dokploy domain of its service with HTTPS and a Let's Encrypt
certificate; Dokploy redirects HTTP to HTTPS. Each service has one Dokploy redirect, created with
**Permanent** checked, which Dokploy turns into a Traefik `redirectRegex` middleware. Traefik
matches the expression against the full request URL and answers `301` to `GET` requests and `308`
to the other methods, path and query preserved.

Website (`jonathan-about-web`), permanent:

```text
^https?://(?:jonathan-about\.com|(?:www\.)?jonathan-about\.fr|(?:www\.)?jonathanabout\.(?:com|fr))(?::\d+)?(/.*)?$
```

```text
https://www.jonathan-about.com${1}
```

Directus (`jonathan-about-directus`), permanent:

```text
^https?://(?:www\.directus\.jonathan-about\.com|(?:www\.)?directus\.jonathan-about\.fr|(?:www\.)?directus\.jonathanabout\.(?:com|fr))(?::\d+)?(/.*)?$
```

```text
https://directus.jonathan-about.com${1}
```

Each block is one Dokploy field: the regex, then the replacement. The expressions are defined in
[`tools/ops/src/redirects.ts`](./tools/ops/src/redirects.ts), and
`tools/ops/test/redirects.test.ts` proves that each one maps every alias, over both schemes, with and
without a port, path and query included, and never matches its canonical host, the other service's
hosts or lookalike hosts. `tools/ops/test/deployment-doc.test.ts` checks that this file shows the
same expressions.

### DNS

Every host above needs an `A` record (and an `AAAA` record if the server has IPv6) that points to
the Dokploy server. Dokploy cannot create DNS records; the deployment session lists the missing
ones.

## Release flow

Dokploy autodeploy is off for both applications; GitHub Actions deploys.

On every push to `master`, the `CI` workflow
([`.github/workflows/ci.yml`](./.github/workflows/ci.yml)) runs formatting, linting, type checks,
tests, the JavaScript budget of each page, the browser tests of the sound and intro engines, both
image builds with a vulnerability scan, the Directus integration tests, the local stack started from
a clean checkout with `scripts/stack.sh`, the end-to-end suite and the Lighthouse budgets against
`compose.yaml`, the dependency audit and secret scanning. CodeQL runs in its own workflow and never
blocks a deployment.

When every job has passed, the `deploy` job runs `node tools/ops/src/deploy/cli.ts`
([`tools/ops/src/deploy`](./tools/ops/src/deploy)):

1. For each application, Directus first, it reads the last successful GitHub deployment of the
   application's environment (`jonathan-about-directus` or `jonathan-about-web`).
2. It deploys the application when there is none, or when one of its Docker build inputs changed
   since that commit: its app directory, `packages/`, `package.json`, `pnpm-lock.yaml`,
   `pnpm-workspace.yaml`, `tsconfig.base.json` and `.dockerignore`. A commit older than the deployed
   one is never deployed.
3. Before the first application it deploys, it reads
   `GET ${DOKPLOY_URL}/api/settings.getDokployVersion`, and stops with an error, deploying nothing,
   when Dokploy is older than 0.31.8 or does not give its version.
4. It creates a GitHub deployment, then calls `POST ${DOKPLOY_URL}/api/application.deploy` with the
   header `x-api-key` and a description unique to the workflow run attempt.
5. It reads `GET ${DOKPLOY_URL}/api/deployment.all?applicationId=…` every 10 seconds until the
   Dokploy deployment with that description is `done`, `error` or `cancelled`, for at most
   30 minutes for Directus and 20 minutes for the website. These timeouts cover the queue, the
   image build on the server and Dokploy's wait for the Swarm update, at most 10 minutes.
6. It marks the GitHub deployment `success` only when Dokploy reports `done`; otherwise `failure`
   (Dokploy reported `error` or `cancelled`) or `error` (timeout, API error). The website is
   deployed only after Directus succeeded or did not need a deployment.

Two deploy jobs never run at once (concurrency group `deploy-production`). Dokploy's deployment
log stays in Dokploy: the CI log, which is public, shows only statuses.

From release 0.31.8, Dokploy deploys an application whose Swarm service has a running container by
updating the service, then waiting for Swarm to finish the update (`mechanizeDockerContainer` in
Dokploy's `packages/server/src/utils/builders/index.ts`, which calls `waitForSwarmServiceUpdate`
from `packages/server/src/utils/docker/swarm-update.ts`). It reports the deployment as `done` once
Swarm has completed the update: the new container is healthy, the old one is stopped, and the
30-second monitor period has passed without a failure. It reports `error` when Swarm pauses the
update or rolls it back, and when the update has not finished within 10 minutes (Dokploy's limit
with these update and rollback configs and one replica); the deployment's log in Dokploy then gives
Swarm's message and the last failure of the new container. For Directus, `done` therefore covers
the whole start period, configuration and seed included: the website is deployed only once the
new Directus serves, and a Directus release that fails or is rolled back ends the deploy job
before the website. Earlier Dokploy releases report `done` as soon as the service is updated,
before the new container starts, which is why CI checks the version.

Dokploy does not wait when the service has no running container, as on its first deployment: it
then reports `done` once Swarm has scheduled the new container. Hence the order of
[Services](#services): deploy the website for the first time once Directus is healthy.

Between the Directus and the website deployments, the website's previous release reads the new
Directus, and a website deployed before Directus is healthy gets no answer from it. The website
handles both cases as follows:

- It reads every field (`*`) of the singletons and of most collections, so a field the schema lacks
  is absent from the answer and the website treats it as empty. It names the fields it reads of
  `skill_groups`, `skills` and the share images, and Directus refuses (`403`) a request that names
  a field or a collection it does not know.
- A request that Directus refuses or fails fails its resource: content already cached keeps being
  served, the pages that need a resource that is not cached answer 503 with `Retry-After: 30` (the
  static 503 page when the resource is the layout), and the website asks Directus again at most
  every five seconds.
- Content cached before a Directus release is served until it is five minutes old and reloaded:
  the startup of a Directus release triggers no cache invalidation.

### Repository settings

| Kind     | Name                              | Value                                                   |
| -------- | --------------------------------- | ------------------------------------------------------- |
| Secret   | `DOKPLOY_API_KEY`                 | a Dokploy API key                                       |
| Variable | `DOKPLOY_URL`                     | the HTTPS origin of the Dokploy panel                   |
| Variable | `DOKPLOY_DIRECTUS_APPLICATION_ID` | the Dokploy application ID of `jonathan-about-directus` |
| Variable | `DOKPLOY_WEB_APPLICATION_ID`      | the Dokploy application ID of `jonathan-about-web`      |

Until all four exist, the deploy job prints the notice "Deployment skipped" with the missing names
and succeeds. `DOKPLOY_URL` must use `https`, so that the API key never travels in clear.

### Dependency updates

Dependabot ([`.github/dependabot.yml`](./.github/dependabot.yml)) opens grouped pull requests for
npm packages, GitHub Actions and container images every Monday. It never proposes the pinned
versions: Node.js, TypeScript, React, Vue.js, Three.js, Directus and the `@directus/*` packages,
pnpm, the base images `node` and `directus/directus`, and a new PostgreSQL major version. Playwright
(`@playwright/test`, `playwright` and `playwright-core`) comes in a pull request of its own: the
browser tests run in the Playwright image that `apps/web/e2e/container.sh`,
`packages/intro/e2e/container.sh` and `packages/sound/e2e/container.sh` name, whose tag must be the
same version, so that pull request also moves the image's tag and digest;
`tools/ops/test/versions.test.ts` fails until they match.

## Operations

- **Logs.** Both containers write one JSON object per line on standard output, without personal data
  or secrets. The website logs one record per request (method, path without query string, status and
  duration), except the health checks `/healthz` and `/readyz`: it logs those at debug level, below
  the `info` level it writes, so they leave no record. Directus logs no record per request
  (`LOGGER_HTTP_AUTO_LOGGING=false`): its request records would carry the client address that
  Traefik forwards, the user agent and the query string. The startup runtime relays the output of
  the Directus processes and turns each line that is not JSON into a record, with `component: "pm2"`
  for the messages of `pm2-runtime`. The startup finds the administrator account through its
  database connection, so `ADMIN_EMAIL` never appears in a request URL.
- **Outbound HTTPS.** Directus needs outbound HTTPS for licence validation and telemetry.
- **Destructive schema changes.** A start refuses a schema change that would drop or alter stored
  data and logs each one (`Destructive schema change`). A release that intends them sets
  `DIRECTUS_ALLOW_DESTRUCTIVE_SCHEMA=true` for that deployment only; the container then applies
  them and logs each applied change. Remove the variable afterwards: unset, it means `false`. Only
  Jonathan sets it; the deployment session never does.
- **Licence.** Without `LICENSE_KEY`, Directus runs on the Core tier: at most 25 collections,
  5 flows and 3 Studio seats, and custom permission rules are ignored. The project uses 10
  collections, 1 flow and 1 seat (2 while a container starts), and no custom permission rule.
  Directus's licensing notes for version 12 say: "Custom permission rules — custom rules on access
  policies will be ignored", and its access control guide defines them: "Custom permissions provide
  more granularity than 'all' or 'none'. They impact what items and fields a user can access, and
  have permission-level validation and presets." (sources: `directus/docs`,
  `content/releases/3.breaking-changes/3.version-12.md` and
  `content/guides/03.auth/2.access-control.md`). In the Directus 12.7.0 code
  (`license/entitlements/lib/custom-permission-rules-enabled.js`), a permission is a custom rule
  unless its fields are `*` and it has no item permissions, validation or presets; every permission
  of this project has that form.

### Administrator recovery without e-mail

Directus has no SMTP configured, so a forgotten password cannot be reset by e-mail. In the Dokploy
UI, open a terminal in the running container of `jonathan-about-directus` (shell `sh`, user
`node`, working directory `/directus`) and run:

```bash
node /directus/cli.js users passwd --email contact@jonathan-about.com --password 'NEW-PASSWORD'
```

The command prints `Password is updated for user <id>`. It was checked on the image of this
repository (Directus 12.7.0): after it, the new password signs in and the old one is refused.
Choose a long random password, sign in, and clear the terminal.

## Manual steps for Jonathan

1. Create a Dokploy API key, store it as the `DOKPLOY_API_KEY` repository secret, and set the three
   repository variables with the values the deployment session reports.
2. Create the missing DNS records.
3. Sign in to Directus with the bootstrap password stored in Dokploy, change it, then remove
   `ADMIN_PASSWORD` from the Directus environment.
4. Enter the Google Tag Manager container ID and the Cookiebot ID in the site settings, in the
   Studio, and set up the container so that every tag fires only after consent. The page sets the
   four Consent Mode v2 types (`ad_storage`, `analytics_storage`, `ad_user_data`,
   `ad_personalization`) to denied before Tag Manager loads, and Cookiebot updates them when the
   visitor decides; Tag Manager itself loads before that decision. Tag Manager fires a tag on its
   triggers whatever the consent state unless the tag requires additional consent: with only their
   built-in consent checks, Google's tags load and send cookieless pings while consent is denied
   (Consent Mode's advanced implementation), and the other tags, custom HTML included, have no
   check at all. In Tag Manager, before publishing the container (step 7 checks the result after
   the first deployment):
   - In every tag, open Advanced Settings, Consent Settings, choose
     `Require additional consent for tag to fire` and add the consent types of the tag's Cookiebot
     category: `analytics_storage` for a statistics tag (the Google tag and the Google Analytics 4
     event tags), `ad_storage`, `ad_user_data` and `ad_personalization` for a marketing tag (Google
     Ads, Floodlight, the conversion linker, any other advertising tag). The tag then fires only if
     every type it lists is granted when its trigger fires, and otherwise neither loads nor sends
     anything (Consent Mode's basic implementation).
   - Tag Manager checks that consent when the trigger fires, not again later: a tag triggered by
     the page load before the visitor decides does not fire on that page, even once the visitor
     accepts. Create a Custom Event trigger with the event name `cookie_consent_update`, which
     Cookiebot pushes to the data layer once the consent state is known (when the visitor decides,
     and on each later page load), and give it to every tag in place of All Pages and the other
     page-load triggers.
   - After the first page, the website changes pages without reloading them, so Tag Manager counts
     the whole visit as one page load. Give the Google tag the tag firing option `Once per page`:
     it then fires once, when consent is first granted, and not again when the visitor confirms a
     choice from `Cookie settings`. It records the later pages itself while the enhanced
     measurement of the Google Analytics 4 web data stream keeps
     `Page changes based on browser history events` selected (Page views, Show advanced settings),
     as it is by default. A tag that must fire on every page the visitor sees, such as an
     advertising page-view tag, keeps the default firing option `Once per event` and gets a
     History Change trigger as well, with the same consent settings (`Once per page` would stop it
     after the first page); it also fires again on the same page when the visitor confirms a choice
     from `Cookie settings`.
   - Use only these four types. Tag Manager counts a type that has no state as granted, and the
     page's defaults set no other (`functionality_storage`, `personalization_storage`,
     `security_storage`): until the visitor decides, such a type would not hold the tag back.
   - In Admin, Container Settings, select `Enable consent overview`. The consent overview of the
     Tags page then lists every tag with its consent settings: none may be left without additional
     consent.
   - Add no consent template, Cookiebot's included: the page already sets the defaults and loads
     Cookiebot, and the template would load Cookiebot a second time.
5. Check that the hosting provider named in the legal notice is the one that actually hosts the
   Dokploy server.
6. When the Open Innovation Grant key arrives, set `LICENSE_KEY` and redeploy Directus.
7. After the first deployment, check what cannot be checked before it:
   - In the logs of both applications in Dokploy, every line is one JSON object, with no IP address,
     user agent or e-mail address.
   - With the IDs of step 4, on a phone over 4G: the Cookiebot banner appears, the home page keeps
     its largest contentful paint under 2.0 s, and `gtm.js` is requested after `uc.js` (network
     panel of the browser). Compare the Cookiebot tag of the page with Cookiebot's manual
     installation guide, and the `Content-Security-Policy` header with Google's guide to Content
     Security Policy for Tag Manager and Google Analytics 4: the session that built the repository
     could not reach those pages.
   - With the container of step 4 published, in a browser with no Cookiebot consent yet (a private
     window, or after deleting the `CookieConsent` cookie), network panel open: until a choice is
     made in the banner, the only requests to other origins go to Cookiebot's hosts and to
     `https://www.googletagmanager.com/gtm.js`. None goes to `gtag/js`, to `*.google-analytics.com`,
     `analytics.google.com` or `*.doubleclick.net`, or to the host of any other tag. After declining
     in the banner, none appears either; after accepting, the tags' requests appear on the same
     page, and following a link of the site then sends the Google tag's page view of the new page (a
     request to `/g/collect` with `en=page_view`). Then start a Tag Assistant session
     (`https://tagassistant.google.com`) on the site, again with no Cookiebot consent: the earliest
     Consent event shows the four types denied (Consent tab, On-page Default column), no event
     before the visitor's choice lists a tag under Tags Fired, and after accepting in the banner the
     latest Consent event shows the four types granted (On-page Update column) and the
     `cookie_consent_update` event that follows lists the tags under Tags Fired.
   - On an iPhone over a slow network: the gate shows at once, `Click to connect` starts the intro,
     and `Skip intro` ends it.
   - The manual checklist of [`docs/accessibility.md`](docs/accessibility.md#manual-checklist),
     including the frame rate of the intro on a mid-range laptop.
