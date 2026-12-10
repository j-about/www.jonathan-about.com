# www.jonathan-about.com

The portfolio of Jonathan About, software engineer in Paris (data/MLOps engineering and web
development). The website opens with a cinematic intro, then works as a terminal-styled website of
several pages: skills, projects, education, contact and legal notice. Every text, link and timing
is content managed in a self-hosted [Directus](https://directus.io) backed by PostgreSQL, so that
no content change needs a code change or a redeployment.

The intro is an unaffiliated homage to the opening title sequence of the 1999 film _The Matrix_.
This project is not affiliated with, endorsed or sponsored by the film's makers or rights holders,
and it contains no footage, audio, title treatment, logo or typeface from the film: the sequence is
recreated with original code, open-licensed fonts and synthesised sound, with Jonathan's name in
place of the title.

## Repository

| Path                | Content                                                                                                                                                  |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`          | The public website: React, routed by React Router in declarative mode and streamed from its own Node.js server, with its Dockerfile and browser tests.   |
| `apps/directus`     | The Directus image: Dockerfile, extensions, versioned schema and configuration, content seed and startup runtime.                                        |
| `packages/shared`   | Content-model types generated from the schema, the intro timeline and the terminal constants, shared by both apps.                                       |
| `packages/fonts`    | Self-hosted, subset fonts with their licences.                                                                                                           |
| `packages/sound`    | The synthesised sound engine of the intro and the terminal.                                                                                              |
| `packages/intro`    | The intro engine: sequencer, Three.js, Canvas 2D and still renderers, development harness and browser tests.                                             |
| `packages/studio`   | Code shared by the Studio extensions: Studio language, terminal face, reduced motion and build tooling.                                                  |
| `tools/ops`         | Domain redirects, the CI deployment to Dokploy, and tests of the stack script, the deployment contract, the pins and the documentation tables.           |
| `tools/share-image` | The renderer of the seed's default share image.                                                                                                          |
| `scripts/`          | The local stack command (`stack.sh`), the secret scan of the pre-commit hook and the Playwright image runner.                                            |
| `compose.yaml`      | The local stack: the production images and the same PostgreSQL major version.                                                                            |
| `DEPLOYMENT.md`     | The deployment contract with every concrete value, the Dokploy settings and the manual steps.                                                            |
| `docs/`             | Architecture, content model, seed mapping, Directus extensions, typography, sound, intro, accessibility, security, measurements, decisions and progress. |

## Prerequisites

- To run the local stack: Docker Engine with the Compose plugin (`docker compose`), Bash, and the
  `od` and `tr` utilities that macOS and Linux ship.
- To develop: Node.js 26.14.0 (`.node-version`) and pnpm 12.26.0 (`packageManager` in
  `package.json`). Node.js 26 no longer bundles Corepack: install pnpm with
  `npm install --global pnpm@12.26.0`.

## Local stack

From a clean clone, one command generates the git-ignored `.env` with random local secrets, builds
the images and starts PostgreSQL, Directus (configuration applied, extensions loaded, seed
imported) and the website, then waits until every service is healthy:

```bash
scripts/stack.sh
```

| Service         | URL                         |
| --------------- | --------------------------- |
| Directus Studio | http://localhost:8055/admin |
| Website         | http://localhost:3000       |

Sign in to the Studio with `ADMIN_EMAIL` and `ADMIN_PASSWORD` from `.env`. A text changed and saved
in the Studio shows on the website within seconds: a Directus flow purges the website's content
cache.

| Command                  | Effect                                                                  |
| ------------------------ | ----------------------------------------------------------------------- |
| `scripts/stack.sh`       | Same as `scripts/stack.sh up`.                                          |
| `scripts/stack.sh up`    | Writes `.env` if needed, builds the images, starts the stack and waits. |
| `scripts/stack.sh env`   | Writes `.env`, or adds the variables it lacks, without starting.        |
| `scripts/stack.sh logs`  | Follows the logs of every service.                                      |
| `scripts/stack.sh down`  | Stops the stack and keeps its data.                                     |
| `scripts/stack.sh reset` | Stops the stack and deletes its data (database and uploads).            |

`.env` is never overwritten: delete it to generate new secrets, together with `scripts/stack.sh
reset`, because the database keeps the first password. Change `DIRECTUS_PORT` or `WEB_PORT` in
`.env` to publish the services on other ports; `sync:pull` needs Directus on port 8055 (see
[Changing the Directus configuration](#changing-the-directus-configuration)).

## Development

```bash
npm install --global pnpm@12.26.0
pnpm install
```

`pnpm install` also installs the Git pre-commit hook (Lefthook), which runs Biome on the staged files
and Gitleaks on the staged changes.

| Script                                                       | Effect                                                                                                               |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `pnpm format`                                                | Formats every file with Biome.                                                                                       |
| `pnpm lint`                                                  | Checks formatting and lint rules with Biome.                                                                         |
| `pnpm lint:fix`                                              | Applies Biome's safe fixes.                                                                                          |
| `pnpm typecheck`                                             | Type-checks every package with TypeScript 7.0.2, and the Directus interfaces with `vue-tsc6` on TypeScript 6.0.3.    |
| `pnpm test`                                                  | Runs the unit and component tests of every package.                                                                  |
| `pnpm types:generate`                                        | Regenerates the content types of `packages/shared` from the versioned schema.                                        |
| `pnpm types:check`                                           | Fails when the generated content types differ from the versioned schema.                                             |
| `pnpm --filter @jonathan-about/directus sync:pull`           | Exports the configuration of the local Directus into `apps/directus/sync`.                                           |
| `pnpm --filter @jonathan-about/directus test:integration`    | Runs the Docker integration tests of the Directus image (build it first).                                            |
| `pnpm --filter "./apps/directus/extensions/*" run build`     | Builds the Directus extensions; `typecheck` and `test` check them.                                                   |
| `pnpm --filter @jonathan-about/directus test:studio`         | Runs the Studio extensions in Chromium against a running stack ([details](./apps/directus/test/studio/README.md)).   |
| `pnpm --filter @jonathan-about/fonts build`                  | Rebuilds the font subsets; `build:check` fails when they differ from their build.                                    |
| `pnpm --filter @jonathan-about/sound test:browser:container` | Runs the sound engine in Chromium, Firefox and WebKit in the Playwright image.                                       |
| `pnpm --filter @jonathan-about/intro harness`                | Serves the intro's development harness on http://127.0.0.1:4318/.                                                    |
| `pnpm --filter @jonathan-about/intro test:browser:container` | Runs the intro's Chromium tests in the Playwright image and rewrites its screenshots.                                |
| `pnpm --filter @jonathan-about/share-image render`           | Renders the seed's share image from the seeded profile; `check` fails when it differs.                               |
| `pnpm --filter @jonathan-about/web dev`                      | Serves the website with hot reload, reading `apps/web/.env` (see `apps/web/.env.example`).                           |
| `pnpm --filter @jonathan-about/web build`                    | Builds the website; `start` serves the build.                                                                        |
| `pnpm --filter @jonathan-about/web test:e2e`                 | Runs the website's browser tests against a running stack, in the six browser projects or those `E2E_BROWSERS` names. |
| `pnpm --filter @jonathan-about/web test:e2e:container`       | Runs them in Firefox and WebKit in the Playwright image.                                                             |
| `pnpm --filter @jonathan-about/web bundle-size`              | Measures the compressed JavaScript each page loads, after a build; fails over 100 kB.                                |
| `pnpm --filter @jonathan-about/web lighthouse`               | Audits the pages and the gate of a running website with Lighthouse CI.                                               |
| `pnpm --filter @jonathan-about/web google-domains`           | Downloads Google's list of its country domains, which the Content-Security-Policy allows.                            |

The website's browser tests run in Chromium, Firefox and WebKit, each on a desktop and on a phone.
On a host with only Chromium, limit them to the Chromium projects, as CI does; `test:e2e:container`
runs the four others ([details](./docs/architecture.md#tests)):

```bash
E2E_BROWSERS=chromium,chromium-mobile pnpm --filter @jonathan-about/web test:e2e
```

### Changing the Directus configuration

Change collections, fields, permissions, flows or settings in the Studio of the local stack, then
export them with `sync:pull` (it needs an administrator token in `DIRECTUS_LOCAL_TOKEN`), and
regenerate the content types:

```bash
DIRECTUS_LOCAL_TOKEN=<token> pnpm --filter @jonathan-about/directus sync:pull
pnpm types:generate
```

`sync:pull` reads the Directus at `http://127.0.0.1:8055`, the URL the committed files were pulled
from: Environment Sync refuses to pull from another URL into the same files. It stops with a message
when `DIRECTUS_PORT` in `.env` is not `8055` or when no Directus answers there. The files it writes
differ from the committed ones only by the changes made in the Studio, whatever database it reads:
records that stand for committed records keep their committed keys
([details](./docs/architecture.md#versioned-configuration)).

Every Directus container applies the versioned configuration when it starts, and refuses changes
that would destroy data unless `DIRECTUS_ALLOW_DESTRUCTIVE_SCHEMA=true`; see
[`docs/architecture.md`](./docs/architecture.md).

## Continuous integration and deployment

Every push to `master` runs the `CI` workflow: formatting, linting, type checks, tests, the
JavaScript budget of each page, the browser tests of the sound and intro engines, the Directus and
website image builds with a vulnerability scan, the dependency audit, secret scanning, the Directus
integration tests, the local stack started from a clean checkout with `scripts/stack.sh` and its
pages checked against the seed, and, against the stack started from both images, the Studio tests,
the website's browser tests in Chromium, Firefox and WebKit on a desktop and a phone with axe
accessibility checks, and the Lighthouse budgets. When it passes, its deploy job releases the
changed applications to Dokploy; until the Dokploy repository settings exist, it skips with a
notice. CodeQL scans the code in a separate workflow, and Dependabot proposes grouped updates that
never touch the pinned versions. [`DEPLOYMENT.md`](./DEPLOYMENT.md) describes the production setup
and the release flow.

## Documentation

- [`docs/architecture.md`](./docs/architecture.md): services, Directus image, startup sequence,
  configuration and seed.
- [`docs/content-model.md`](./docs/content-model.md): collections, fields, access and flow.
- [`docs/seed-mapping.md`](./docs/seed-mapping.md): how the previous content became the seed.
- [`docs/extensions.md`](./docs/extensions.md): the `ascii-art` and `intro-preview` Studio
  interfaces and the `intro-validation` and `education-order` hooks.
- [`docs/typography.md`](./docs/typography.md) and [`docs/sound.md`](./docs/sound.md): fonts and
  sound.
- [`docs/intro.md`](./docs/intro.md): the intro engine, its screenshots, flashes, frame times and
  bundle.
- [`docs/accessibility.md`](./docs/accessibility.md): how the website meets WCAG 2.2 AA, and the
  manual keyboard and screen-reader checklist.
- [`docs/security.md`](./docs/security.md): headers, Content Security Policy, tokens and preview.
- [`docs/measurements.md`](./docs/measurements.md): measured timings and sizes.
- [`docs/decisions/`](./docs/decisions/): the decision records (framework, visual editing).
- [`docs/PROGRESS.md`](./docs/PROGRESS.md): the checklist of the definition of done.

## Licence

[MIT](./LICENSE), copyright Jonathan About. The fonts in `packages/fonts/files` keep their own
licences, shipped next to them: SIL Open Font License 1.1 for Courier Prime and BIZ UDGothic,
Apache License 2.0 for Kosugi Maru. The website serves the licences of the npm packages bundled into
its JavaScript (React, React Router, three.js and the others) at `/licenses.txt`, which every script
that bundles one names in a comment at its top (`apps/web/vite-plugins/licenses.ts`).
