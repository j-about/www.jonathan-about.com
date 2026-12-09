# Measurements

## Intro

Measured in Chromium with the development harness of `packages/intro` and recorded in
[`intro.md`](./intro.md): the reference screenshots at the moments derived from the seeded timeline
([Screenshots](./intro.md#screenshots)), the flash analysis of the whole sequence
([Flashes](./intro.md#flashes-wcag-231), `measurements/intro-flash.json`), the frame times with the
CPU slowed four times ([Frame times](./intro.md#frame-times),
`measurements/intro-frame-times.json`), the long tasks, gaps between animation frames and keydown
durations while the glyphs are prepared
([Responsiveness during the preparation](./intro.md#responsiveness-during-the-preparation),
`measurements/intro-preparation.json`) and the size of the engine ([Bundle](./intro.md#bundle)).

## Directus startup

Measured on the local stack (`compose.yaml`) on a 4-CPU, 16 GB Linux host, with the image built
from `apps/directus/Dockerfile`. "Ready" is the time from `docker compose up` to the ready marker
(configuration applied and seed done); "healthy" is the time to the first passing health check.
Three runs each.

| Start                                                    | Ready       | Healthy     |
| -------------------------------------------------------- | ----------- | ----------- |
| Empty database (install, configure, seed)                | 12.1–13.2 s | 12.9–15.1 s |
| Installed database, without `ADMIN_PASSWORD` (no change) | 12.1–12.8 s | 13.4–13.6 s |

Most of the time is the Directus server start (about 8 s until `/server/ping` answers) and the
Environment Sync push (about 3.5 s, whether or not it changes anything). The health check's start
period, 300 s, is sized from the timeouts of the startup rather than from these figures; see
[`architecture.md`](./architecture.md#configuration-and-seed).

The Docker integration tests (`pnpm --filter @jonathan-about/directus test:integration`) cover a
first boot, a restart without `ADMIN_PASSWORD`, two containers starting at once on an empty
database and the refusal of a destructive change; they run in about two minutes.

## Website

Measured on 2026-12-08 on a 4-CPU, 16 GB Linux host, against the local stack (`compose.yaml`) with
the image built from `apps/web/Dockerfile` and the content seed, without tracking IDs (so no
third-party script loads).

### JavaScript per page

`pnpm --filter @jonathan-about/web bundle-size` after `pnpm --filter @jonathan-about/web build`:
the JavaScript loaded with the document, each file compressed on its own (Brotli quality 11, gzip
level 9). Every page loads eight files; modules loaded on demand (visual editing in the preview,
the intro engine) are not counted.

| Page               | Brotli   | gzip     | Budget (100 kB) |
| ------------------ | -------- | -------- | --------------- |
| `/`                | 116.5 kB | 132.7 kB | over            |
| `/skills`          | 116.5 kB | 132.7 kB | over            |
| `/projects`        | 116.5 kB | 132.7 kB | over            |
| `/projects/<slug>` | 116.5 kB | 132.7 kB | over            |
| `/education`       | 116.5 kB | 132.7 kB | over            |
| `/contact`         | 116.5 kB | 132.7 kB | over            |
| `/legal`           | 116.5 kB | 132.7 kB | over            |
| 404 (`*`)          | 116.3 kB | 132.5 kB | over            |

| File                                 | Brotli  | Content                                                                                  |
| ------------------------------------ | ------- | ---------------------------------------------------------------------------------------- |
| `entry.client`                       | 59.8 kB | React DOM and the client entry                                                           |
| `components`                         | 35.3 kB | React and React Router                                                                   |
| `seo`                                | 17.9 kB | the website's shared code: terminal, gate, screens, commands, sound engine, page outputs |
| `root`                               | 2.1 kB  | root route                                                                               |
| manifest, runtime, JSX runtime, page | 1.4 kB  | route manifest and small modules                                                         |

The framework alone, React 19.3 and React Router 8.5 hydrating a document with the components the
website uses (`hydrateRoot`, `HydratedRouter`, `Links`, `Meta`, `Outlet`, `Scripts`,
`ScrollRestoration`, `Link`, `NavLink` and the route hooks), bundled and minified on its own,
compresses to 96.0 kB with Brotli (111.7 kB gzip). The budget of 100 kB per page, framework
included, therefore leaves 4 kB for the website's own code; the pages are 16.5 kB over it.

Over the network the website sends gzip (Express `compression`): Lighthouse counts 135.4 kB of
script transfer per page.

### Lighthouse

`pnpm --filter @jonathan-about/web lighthouse http://localhost:13100` with Chrome for Testing
158.0.8127.88 headless, Lighthouse 13.6.0 (`@lhci/cli` 0.16.1), mobile form factor (412x823 at
1.75), simulated throttling (150 ms round trip, 1.6 Mbit/s, CPU slowdown 4). Three runs per page;
the medians below. Every assertion passed: scores of at least 95, largest contentful paint (LCP)
under 2 s, cumulative layout shift (CLS) under 0.05, total blocking time (TBT, the lab proxy for
interaction to next paint) under 200 ms.

| Page (intro seen)    | Performance | Accessibility | Best practices | SEO | LCP    | CLS | TBT  |
| -------------------- | ----------- | ------------- | -------------- | --- | ------ | --- | ---- |
| `/`                  | 100         | 100           | 100            | 100 | 759 ms | 0   | 0 ms |
| `/skills`            | 100         | 100           | 100            | 100 | 764 ms | 0   | 0 ms |
| `/projects`          | 100         | 100           | 100            | 100 | 764 ms | 0   | 0 ms |
| `/projects/suretbon` | 100         | 100           | 100            | 100 | 768 ms | 0   | 0 ms |
| `/education`         | 100         | 100           | 100            | 100 | 768 ms | 0   | 0 ms |
| `/contact`           | 100         | 100           | 100            | 100 | 762 ms | 0   | 0 ms |
| `/legal`             | 100         | 100           | 100            | 100 | 765 ms | 0   | 0 ms |
| `/`, gate            | 100         | 100           | 100            | 100 | 764 ms | 0   | 0 ms |

The largest contentful paint is text in every case (the command field's placeholder on content
pages, the gate's controls on the gate), painted with the first frame once the preloaded font has
arrived. This build of the website loads no intro engine, so the gate figures do not include one.

### Browser tests

| Run                                                         | Tests | Result     | Time    |
| ----------------------------------------------------------- | ----- | ---------- | ------- |
| Host: setup, Chromium desktop and phone, screenshots, stack | 205   | all passed | 1.8 min |
| Container: setup, Firefox and WebKit, desktop and phone     | 389   | all passed | 4.7 min |

The revalidation test (a change saved in Directus, then shown by the website, then restored) took
about one second in each Chromium project.
