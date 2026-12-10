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

| Page               |  Brotli |     gzip | Budget (100 kB) | Framework mode, Brotli | Framework mode, gzip |
| ------------------ | ------: | -------: | --------------- | ---------------------: | -------------------: |
| `/`                | 88.8 kB | 102.3 kB | within          |               116.5 kB |             132.7 kB |
| `/skills`          | 88.8 kB | 102.3 kB | within          |               116.5 kB |             132.7 kB |
| `/projects`        | 88.8 kB | 102.3 kB | within          |               116.5 kB |             132.7 kB |
| `/projects/<slug>` | 88.8 kB | 102.3 kB | within          |               116.5 kB |             132.7 kB |
| `/education`       | 88.8 kB | 102.3 kB | within          |               116.5 kB |             132.7 kB |
| `/contact`         | 88.8 kB | 102.3 kB | within          |               116.5 kB |             132.7 kB |
| `/legal`           | 88.8 kB | 102.3 kB | within          |               116.5 kB |             132.7 kB |
| 404 (`*`)          | 88.8 kB | 102.3 kB | within          |               116.3 kB |             132.5 kB |

What the client entry holds, from the source map of the same build (each part's share of the
compressed file):

| Part                                                                                          |  Brotli |
| --------------------------------------------------------------------------------------------- | ------: |
| React 19.3 and React DOM, with the scheduler and the JSX runtime                              | 59.7 kB |
| React Router 8.5 in declarative mode                                                          | 10.1 kB |
| the website's code: terminal, gate, screens, commands, sound engine, page outputs, data store | 18.3 kB |
| bundler runtime and the licence comment                                                       |  0.7 kB |

Over the network the client files are sent as their precompressed Brotli variants: Lighthouse counts
one script of 89.8 kB transferred per page (the 88.8 kB file and its response headers).

### Intro chunks

The intro engine is imported on demand (`app/lib/intro-loader.ts`) and makes two chunks of the same
build, outside every page's static imports: only the gate, once interactive and at low priority, and
`replay` load them. Each file compressed on its own, as above:

| Chunk             | Holds                                                    |      Raw |   Brotli |     gzip |
| ----------------- | -------------------------------------------------------- | -------: | -------: | -------: |
| `intro-<hash>.js` | `@jonathan-about/intro`: sequence, renderers, glyph prep |  61.2 kB |  20.3 kB |  22.5 kB |
| `three-<hash>.js` | three.js 0.187.0: `WebGLRenderer` and what it needs      | 524.9 kB | 105.5 kB | 128.2 kB |
| Both              |                                                          | 586.1 kB | 125.7 kB | 150.7 kB |

The engine's three faces are the WOFF2 files the website already serves for
`@jonathan-about/fonts/fonts.css`; the engine loads them with `document.fonts.load`, so no font is
fetched twice.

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

### Document headers

Measured on 2026-12-10 with `curl` on the local stack: the response headers of an HTML document
(`/skills` with the intro seen, as the website sends them, without a reverse proxy) take 9,824
bytes, of which the Content-Security-Policy takes 9,080. One `https://*.google.<TLD>` source per
country domain of Google in `img-src` and in `connect-src` makes most of it
([`security.md`](./security.md#third-party-origins)); the Brotli-compressed body of the same
document is 3,265 bytes.

### Lighthouse

`pnpm --filter @jonathan-about/web lighthouse http://localhost:13701` with Chrome for Testing
158.0.8127.88 headless, Lighthouse 13.6.0 (`@lhci/cli` 0.16.1), mobile form factor (412x823 at
1.75), simulated throttling (150 ms round trip, 1.6 Mbit/s, CPU slowdown 4). Three runs per page;
the medians below. Every assertion passed: scores of at least 95, largest contentful paint (LCP)
under 2 s, cumulative layout shift (CLS) under 0.05, total blocking time (TBT, the lab proxy for
interaction to next paint) under 200 ms, and, on content pages, at most 100,000 bytes of script
transfer (89,785 bytes on every page).

| Page (intro seen)    | Performance | Accessibility | Best practices | SEO | LCP    | CLS | TBT  |
| -------------------- | ----------- | ------------- | -------------- | --- | ------ | --- | ---- |
| `/`                  | 100         | 100           | 100            | 100 | 760 ms | 0   | 0 ms |
| `/skills`            | 100         | 100           | 100            | 100 | 755 ms | 0   | 0 ms |
| `/projects`          | 100         | 100           | 100            | 100 | 756 ms | 0   | 2 ms |
| `/projects/suretbon` | 100         | 100           | 100            | 100 | 755 ms | 0   | 0 ms |
| `/education`         | 100         | 100           | 100            | 100 | 754 ms | 0   | 0 ms |
| `/contact`           | 100         | 100           | 100            | 100 | 759 ms | 0   | 3 ms |
| `/legal`             | 100         | 100           | 100            | 100 | 758 ms | 0   | 4 ms |
| `/`, gate            | 100         | 100           | 100            | 100 | 758 ms | 0   | 6 ms |

The largest contentful paint is text in every case, painted with the first frame once the preloaded
font has arrived: the command field's placeholder on `/`, the heading of the first skill group on
`/skills`, the summary of the first project on `/projects`, the project's ASCII logo on
`/projects/suretbon`, the detail line of a qualification on `/education`, a contact address on
`/contact`, an item of the legal notice on `/legal`, and the sound button of the gate's controls on
the gate. Content pages load nothing of the intro: one script per page. Where it is not zero, the
total blocking time of a content page comes from tasks of the client entry between 1.5 and 1.6 s in
the simulation, 51 to 92 ms long; the highest of the 21 runs is 42 ms, on `/projects/suretbon`.

The gate fetches the intro chunks once it is interactive, the page has loaded and the browser is
idle: Lighthouse counts three scripts of 217,375 bytes transferred (the client entry,
`intro-<hash>.js` with 21,194 bytes and `three-<hash>.js` with 106,415 bytes). Lighthouse lists the
two at a low network priority, like the client entry, requested 124 to 161 ms into the load, once
every request of the page (document, client entry, stylesheet, terminal font, icon) has completed.
The rain and trace faces start loading in the same idle callback (125 to 162 ms; 5,575 and 2,490
bytes). In Lighthouse's simulation the gate then has one long task after its first paint that
content pages do not have, of 61 to 69 ms at 2.00 to 2.14 s: total blocking time 6 to 10 ms over the
three runs, and time to interactive 1.48 to 1.56 s (0.76 s for `/` with the intro seen). Measured
directly in Chromium with the CPU slowed down four times, evaluating the engine takes 3 to 5 ms and
three.js 14 to 28 ms, each in a task of its own, none of them a long task.

### Interaction to next paint of connect and replay

Measured on the built website (the image built from `apps/web/Dockerfile`, on the local stack) in
Chrome for Testing 158.0.8127.88 headless through Playwright, on Lighthouse's mid-range phone
(412x823 at 1.75, touch, a phone's user agent) with the CPU slowed down four times (Chrome DevTools
Protocol `Emulation.setCPUThrottlingRate`). An interaction's latency is the longest Event Timing
entry with its `interactionId` (`PerformanceObserver` of type `event`, `durationThreshold` 16), from
the input to the next paint, in steps of 8 ms. Ten interactions per case, each on a new page:
connect on the gate of `/skills`, by click and by Enter, once the idle prefetch had brought the
engine ("prefetched") and with the engine's chunk held back until after the interaction ("not
arrived"); replay on `/skills` with the intro seen, by the status bar's button and by the `replay`
command, first with the engine not loaded yet, then again with it loaded.

The first two columns start the engine in the task of the interaction; the last two are the website
as built, which starts it after the next frame
([`architecture.md`](./architecture.md#gate-and-intro)).

| Interaction                          | In the interaction, median | Max    | After the frame, median | Max    |
| ------------------------------------ | -------------------------- | ------ | ----------------------- | ------ |
| connect, click, prefetched           | 260 ms                     | 304 ms | 112 ms                  | 152 ms |
| connect, click, not arrived          | 112 ms                     | 208 ms | 124 ms                  | 144 ms |
| connect, Enter, prefetched           | 248 ms                     | 432 ms | 104 ms                  | 120 ms |
| connect, Enter, not arrived          | 104 ms                     | 160 ms | 104 ms                  | 120 ms |
| replay, status bar, not loaded       | 156 ms                     | 184 ms | 136 ms                  | 176 ms |
| replay, status bar, loaded           | 108 ms                     | 144 ms | 32 ms                   | 64 ms  |
| replay, `replay` command, not loaded | 136 ms                     | 176 ms | 124 ms                  | 136 ms |
| replay, `replay` command, loaded     | 88 ms                      | 104 ms | 32 ms                   | 32 ms  |

When the engine is there, its start (the WebGL context, the renderer, the layout and the plan: the
longest task after the interaction, 63 to 155 ms) no longer delays the paint. When it has not
arrived, it starts later in both builds, and the two columns differ by no more than the spread of
the runs. What remains in the interaction must stay in the gesture: the page's first interaction
creates and resumes the audio context (44 to 58 ms with the slowdown) and starts the power-on sound,
and React renders the stage; this is why the cases that come first on their page (connect, and
replay with the engine not loaded) take about 100 ms or more, and replay with the engine loaded,
whose audio context already exists, does not. Their medians are 104 to 136 ms; none of the 80
interactions reaches the 200 ms limit of the target, the slowest taking 176 ms, the first
interaction of its page.

### Browser tests

| Run                                                         | Tests | Result     | Time     |
| ----------------------------------------------------------- | ----- | ---------- | -------- |
| Host: setup, Chromium desktop and phone, screenshots, stack | 318   | all passed | 4.1 min  |
| Container: setup, Firefox and WebKit, desktop and phone     | 613   | all passed | 10.1 min |

Each browser project runs 153 tests, 14 of them in `e2e/intro.spec.ts`. The intro tests skip the
intro or end it with Escape, except the 3-second still version, which plays to its end in Chromium
on desktop.

The revalidation test (a change saved in Directus, then shown by the website, then restored) took
about one second in each Chromium project.
