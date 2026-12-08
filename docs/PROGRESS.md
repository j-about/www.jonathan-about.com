# Progress

Single checklist of the definition of done. Each item has a status (`todo`, `in progress`,
`done`, `blocked`) and the evidence that proves it (command, test, screenshot).

## Facts verified before building

| Fact                               | Evidence                                                                                                                                                                                       | Result                                                                                                                                                                                           |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Directus 12.7.0 exists             | `npm view directus dist-tags.latest` → `12.7.0`; image `directus/directus:12.7.0@sha256:f197911d949a37d882f781b0381955b851c86625435014cd67bdaf3eabcff2a7`                                      | ok                                                                                                                                                                                               |
| Node.js 26.14.0 exists             | `https://nodejs.org/dist/index.json` (2026-11-30, LTS "Lithium"); image `node:26.14.0-slim@sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389`                            | ok                                                                                                                                                                                               |
| TypeScript 7.0.2 exists            | `npm view typescript dist-tags.latest` → `7.0.2` (native `tsc`)                                                                                                                                | ok                                                                                                                                                                                               |
| React 19.3.1 exists                | `npm view react dist-tags.latest` → `19.3.1`                                                                                                                                                   | ok                                                                                                                                                                                               |
| Vue.js 3.5.47 exists               | `npm view vue dist-tags.latest` → `3.5.47`                                                                                                                                                     | ok                                                                                                                                                                                               |
| Three.js 0.187.0 exists            | `npm view three dist-tags.latest` → `0.187.0`                                                                                                                                                  | ok                                                                                                                                                                                               |
| Vue shipped by Directus 12.7.0     | `/directus/node_modules/.pnpm/vue@3.5.43_typescript@5.9.3` in the image; `@directus/extensions-sdk@18.1.2` depends on `vue@3.5.43`                                                             | 3.5.43: patch-level difference with 3.5.47, no conflict                                                                                                                                          |
| Node.js shipped by Directus 12.7.0 | `node --version` in the image → `v26.13.1`                                                                                                                                                     | runtime of the Directus image; extensions are built with 26.14.0                                                                                                                                 |
| Corepack in Node.js 26             | `which corepack` in `node:26.14.0-slim` → absent                                                                                                                                               | pnpm is installed explicitly (`npm install -g pnpm@12.26.0`)                                                                                                                                     |
| Environment Sync                   | `@directus/cli@12.5.1` (`d6s sync pull/diff/push`), requires Directus ≥ 12.2.0 and an admin token; files under `directus/<project>/{schema,data}` plus `id_map.json`                           | used, see `docs/architecture.md`                                                                                                                                                                 |
| Core tier counting                 | `@directus/api` `license/entitlements/lib/{collections,seats,flows}.js` in the 12.7.0 image                                                                                                    | folders and disabled collections are not counted; seats are active users whose policies grant admin or app access; active flows are counted                                                      |
| Custom permission rules            | `license/entitlements/lib/custom-permission-rules-enabled.js`                                                                                                                                  | a permission is a custom rule unless `fields` contains `*` and it has no `permissions`, `validation` or `presets`                                                                                |
| Preview Base URL                   | migration `20260924A-add-preview-base-url` adds `directus_settings.preview_base_url`; Studio exposes it as `{{$preview_base_url}}` in a collection's Preview URL                               | used                                                                                                                                                                                             |
| PostgreSQL major                   | Directus documents support for "LTS versions" without an upper bound; its repository sandbox uses PostgreSQL 18; PostgreSQL 19 images exist but nothing shows Directus 12.7.0 was tested on 19 | PostgreSQL 18                                                                                                                                                                                    |
| Dokploy Swarm JSON                 | DeepWiki on `Dokploy/dokploy` (`generateConfigContainer`)                                                                                                                                      | `HealthCheck` keys `Test`, `Interval`, `Timeout`, `StartPeriod`, `Retries` (durations in ns); `UpdateConfig` keys `Parallelism`, `Delay`, `FailureAction`, `Monitor`, `MaxFailureRatio`, `Order` |
| Repository                         | `gh api repos/j-about/www.jonathan-about.com`: recreated 2026-12-08T17:48:40Z, SHA-256 object format, one initial commit with `LICENSE`                                                        | work starts from that commit                                                                                                                                                                     |
| GraphQL switch                     | `@directus/env` defaults of 12.7.0: `GRAPHQL_INTROSPECTION`, no variable that disables `/graphql`; anonymous `POST /graphql` with an introspection query on the built image → `400`            | `GRAPHQL_INTROSPECTION=false`; the endpoint stays, with no public permission                                                                                                                     |
| `IP_TRUST_PROXY`                   | Context7 `/directus/docs` (security limits: Express `trust proxy` setting); DeepWiki `directus/directus` (`getTrustValue`, numeric hop count); Directus casts numeric strings to numbers       | `1` trusts exactly the nearest hop                                                                                                                                                               |
| Concurrent startups                | integration test "two containers starting at once": the second container blocked in `pg_advisory_lock` stalled the first one's `CREATE INDEX CONCURRENTLY` migration (`Add Retention Indexes`) | the lock is polled with `pg_try_advisory_lock`                                                                                                                                                   |
| Health check start interval        | `docker inspect` of the built image: `StartInterval` 2 s (Docker Engine 29.9.3)                                                                                                                | used                                                                                                                                                                                             |
| Image builds in this session       | the session's HTTPS proxy re-signs TLS; `npm install` inside `node:26.14.0-slim` fails with `SELF_SIGNED_CERT_IN_CHAIN`                                                                        | builds here pass `--build-arg NODE_IMAGE=` a local image that adds the proxy CA; the repository Dockerfile is unchanged                                                                          |

## Definition of done

| #   | Item                                                                    | Status      | Evidence                                           |
| --- | ----------------------------------------------------------------------- | ----------- | -------------------------------------------------- |
| 1.1 | Repository layout of the deployment contract                            | in progress | `apps/directus`, `packages/shared`, `compose.yaml` |
| 1.2 | `LICENSE` (MIT, Jonathan About)                                         | done        | `LICENSE` (from the repository's initial commit)   |
| 1.3 | `README.md`                                                             | todo        |                                                    |
| 1.4 | `DEPLOYMENT.md` complete                                                | todo        |                                                    |
| 2.1 | One command generates `.env` and starts the stack                       | todo        |                                                    |
| 2.2 | Every page renders the seeded content                                   | todo        |                                                    |
| 2.3 | The intro plays as specified                                            | todo        |                                                    |
| 3.1 | Studio edit shows on the website within seconds (end-to-end test)       | todo        |                                                    |
| 4.1 | CI green on `master` (all jobs)                                         | todo        |                                                    |
| 4.2 | Deploy job skips cleanly without Dokploy settings                       | todo        |                                                    |
| 5.1 | Pinned versions exact in lockfile and Dockerfiles                       | in progress |                                                    |
| 6.1 | Intro screenshots at derived timestamps (Chromium, deterministic clock) | todo        |                                                    |
| 6.2 | Terminal, pages, accessibility, performance and SEO measured in `docs/` | todo        |                                                    |
| 7.1 | No secret in git history                                                | in progress | gitleaks (see above)                               |
| 7.2 | Every `.env.example` complete                                           | in progress | `apps/directus/.env.example`                       |
| 7.3 | Documentation consistent with the code                                  | todo        |                                                    |
| 7.4 | Comments follow the comment policy                                      | todo        |                                                    |
| 8.1 | Independent review run on the final state, issues fixed or recorded     | todo        |                                                    |
| 9.1 | Final message to Jonathan                                               | todo        |                                                    |

## Verification log

| Date       | Check                                                                                     | Result                                                                                                                                                           |
| ---------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-08 | `pnpm --filter @jonathan-about/directus test` (unit)                                      | 7 files, 100 tests passed                                                                                                                                        |
| 2026-12-08 | `pnpm --filter @jonathan-about/directus test:integration` (Docker)                        | 7 tests passed: first boot, seats, service account, restart without `ADMIN_PASSWORD`, concurrent startups, destructive change refused, then applied when allowed |
| 2026-12-08 | `pnpm types:check`                                                                        | generated types match the versioned schema                                                                                                                       |
| 2026-12-08 | Local stack: site-reader token on `/items/*`, anonymous `/items/*`, `/assets/*`, `/users` | 200 for the reader on content, 403 anonymous and 403 for the reader on `/users`                                                                                  |
| 2026-12-08 | Startup timings, three runs each                                                          | see `docs/measurements.md`                                                                                                                                       |

## Library documentation sources

Context7 and DeepWiki are both available in this session. `directus.com` is not reachable from the
session network; Directus documentation is read through Context7 (`/directus/docs`) and DeepWiki
(`directus/directus`, `directus/docs`).

## Open questions for Jonathan

_Aucune pour le moment._

## Blockers

_None._
