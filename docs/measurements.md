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

Measured on 2026-12-09 on a 4-CPU, 16 GB Linux host, against the local stack (`compose.yaml`) with
the image built from `apps/web/Dockerfile` and the content seed, without tracking IDs (so no
third-party script loads).

### JavaScript per page

`pnpm --filter @jonathan-about/web bundle-size` after `pnpm --filter @jonathan-about/web build`: the
JavaScript loaded with the document, each file compressed on its own (Brotli quality 11, gzip level
9). Every page loads one file, the client entry; modules loaded on demand (visual editing in the
preview, the intro engine) are not counted. The last two columns are the same website built with
React Router in framework mode, which loaded eight files per page.

| Page               |  Brotli |    gzip | Budget (100 kB) | Framework mode, Brotli | Framework mode, gzip |
| ------------------ | ------: | ------: | --------------- | ---------------------: | -------------------: |
| `/`                | 86.3 kB | 99.5 kB | within          |               116.5 kB |             132.7 kB |
| `/skills`          | 86.3 kB | 99.5 kB | within          |               116.5 kB |             132.7 kB |
| `/projects`        | 86.3 kB | 99.5 kB | within          |               116.5 kB |             132.7 kB |
| `/projects/<slug>` | 86.3 kB | 99.5 kB | within          |               116.5 kB |             132.7 kB |
| `/education`       | 86.3 kB | 99.5 kB | within          |               116.5 kB |             132.7 kB |
| `/contact`         | 86.3 kB | 99.5 kB | within          |               116.5 kB |             132.7 kB |
| `/legal`           | 86.3 kB | 99.5 kB | within          |               116.5 kB |             132.7 kB |
| 404 (`*`)          | 86.3 kB | 99.5 kB | within          |               116.3 kB |             132.5 kB |

What the client entry holds, from the source map of the same build (each part's share of the
compressed file):

| Part                                                                                          |  Brotli |
| --------------------------------------------------------------------------------------------- | ------: |
| React 19.3 and React DOM, with the scheduler and the JSX runtime                              | 59.6 kB |
| React Router 8.5 in declarative mode                                                          | 10.0 kB |
| the website's code: terminal, gate, screens, commands, sound engine, page outputs, data store | 15.9 kB |
| bundler runtime                                                                               |  0.8 kB |

Over the network the client files are sent as their precompressed Brotli variants: Lighthouse counts
one script of 87.3 kB transferred per page (the 86.3 kB file and its response headers).

### Framework floors

The JavaScript of an empty two-page application (a heading, a paragraph of server data and a link to
the other page) with each candidate framework, measured in headless Chromium until the network was
idle, each file compressed on its own, inline scripts included. The method and the candidates are
described in [`decisions/0001-web-framework.md`](./decisions/0001-web-framework.md).

| Candidate                                 |         Brotli |           gzip |
| ----------------------------------------- | -------------: | -------------: |
| React Router 8.5.3, framework mode        | 100.5–101.0 kB | 115.1–115.7 kB |
| React Router 8.5.3, data mode             |        85.9 kB |        99.1 kB |
| React Router 8.5.3, declarative mode      |        70.8 kB |        81.7 kB |
| TanStack Start 1.170.1                    |        97.6 kB |       112.4 kB |
| Vike 0.4.271                              |        84.9 kB |        97.6 kB |
| Astro 7.4.14                              |        66.5 kB |        76.5 kB |
| React 19.3.1 and `react-dom/client` alone |        58.1 kB |        67.4 kB |

### Lighthouse

`pnpm --filter @jonathan-about/web lighthouse http://localhost:13200` with Chrome for Testing
158.0.8127.88 headless, Lighthouse 13.6.0 (`@lhci/cli` 0.16.1), mobile form factor (412x823 at
1.75), simulated throttling (150 ms round trip, 1.6 Mbit/s, CPU slowdown 4). Three runs per page;
the medians below. Every assertion passed: scores of at least 95, largest contentful paint (LCP)
under 2 s, cumulative layout shift (CLS) under 0.05, total blocking time (TBT, the lab proxy for
interaction to next paint) under 200 ms, and, on content pages, at most 100,000 bytes of script
transfer (87,288 bytes on every page).

| Page (intro seen)    | Performance | Accessibility | Best practices | SEO | LCP    | CLS | TBT   |
| -------------------- | ----------- | ------------- | -------------- | --- | ------ | --- | ----- |
| `/`                  | 100         | 100           | 100            | 100 | 768 ms | 0   | 6 ms  |
| `/skills`            | 100         | 100           | 100            | 100 | 769 ms | 0   | 20 ms |
| `/projects`          | 100         | 100           | 100            | 100 | 761 ms | 0   | 1 ms  |
| `/projects/suretbon` | 100         | 100           | 100            | 100 | 757 ms | 0   | 0 ms  |
| `/education`         | 100         | 100           | 100            | 100 | 759 ms | 0   | 6 ms  |
| `/contact`           | 100         | 100           | 100            | 100 | 758 ms | 0   | 0 ms  |
| `/legal`             | 100         | 100           | 100            | 100 | 758 ms | 0   | 4 ms  |
| `/`, gate            | 100         | 100           | 100            | 100 | 760 ms | 0   | 0 ms  |

The largest contentful paint is text in every case (the command field's placeholder on content
pages, the gate's controls on the gate), painted with the first frame once the preloaded font has
arrived. This build of the website loads no intro engine, so the gate figures do not include one.

### Browser tests

| Run                                                         | Tests | Result     | Time    |
| ----------------------------------------------------------- | ----- | ---------- | ------- |
| Host: setup, Chromium desktop and phone, screenshots, stack | 205   | all passed | 3.0 min |
| Container: setup, Firefox and WebKit, desktop and phone     | 389   | all passed | 8.6 min |

The revalidation test (a change saved in Directus, then shown by the website, then restored) took
about one second in each Chromium project.
