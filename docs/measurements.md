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

Measured on 2026-12-08 on the local stack (`compose.yaml`) on a 4-CPU, 16 GB Linux host, with the
image built from `apps/directus/Dockerfile` at commit c6a5af3. "Ready" is the time from
`docker compose up` to the ready marker (configuration applied and seed done); "healthy" is the time
to the first passing health check. Three runs each.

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
database and the refusal of a destructive change; on that build they ran in about two minutes.

## Website

Measured on 2026-12-10 on a 4-CPU, 16 GB Linux host, against the local stack (`compose.yaml`) with
the image built from `apps/web/Dockerfile` at commit 0a94754 and the content seed, without tracking
IDs (so no third-party script loads), except where a part gives another day. The host is shared with
other work, but no other browser run, Lighthouse run or timing ran during Lighthouse, the timings or
the browser tests.

### JavaScript per page

`pnpm --filter @jonathan-about/web bundle-size` after `pnpm --filter @jonathan-about/web build` at
commit 0a94754: the JavaScript loaded with the document, each file compressed on its own (Brotli
quality 11, gzip level 9). Every page loads one file, the client entry; modules loaded on demand
(visual editing in the preview, the intro engine) are not counted. The last two columns were
measured the same way on 2026-12-08, on an earlier version of the website (commit 4fd84f2) built
with React Router in framework mode, which loaded eight files per page. The website's own code has
grown since: its first build in declarative mode, commit c15808d of the same day, loaded 86.2 kB
(Brotli) and 99.4 kB (gzip) per page.

| Page               |  Brotli |     gzip | Budget (100 kB) | Framework mode, Brotli | Framework mode, gzip |
| ------------------ | ------: | -------: | --------------- | ---------------------: | -------------------: |
| `/`                | 89.6 kB | 103.3 kB | within          |               116.5 kB |             132.7 kB |
| `/skills`          | 89.6 kB | 103.3 kB | within          |               116.5 kB |             132.7 kB |
| `/projects`        | 89.6 kB | 103.3 kB | within          |               116.5 kB |             132.7 kB |
| `/projects/<slug>` | 89.6 kB | 103.3 kB | within          |               116.5 kB |             132.7 kB |
| `/education`       | 89.6 kB | 103.3 kB | within          |               116.5 kB |             132.7 kB |
| `/contact`         | 89.6 kB | 103.3 kB | within          |               116.5 kB |             132.7 kB |
| `/legal`           | 89.6 kB | 103.3 kB | within          |               116.5 kB |             132.7 kB |
| 404 (`*`)          | 89.6 kB | 103.3 kB | within          |               116.3 kB |             132.5 kB |

What the client entry holds, from the source map of a build of the same commit with source maps
(each part's share of the compressed file, in proportion to its bytes):

| Part                                                                                          |  Brotli |
| --------------------------------------------------------------------------------------------- | ------: |
| React 19.3 and React DOM, with the scheduler and the JSX runtime                              | 59.7 kB |
| React Router 8.5 in declarative mode                                                          |  9.8 kB |
| the website's code: terminal, gate, screens, commands, sound engine, page outputs, data store | 19.4 kB |
| bundler runtime and the licence comment                                                       |  0.8 kB |

Over the network the client files are sent as their precompressed Brotli variants: Lighthouse counts
one script of 90.6 kB transferred per page (the 89.6 kB file and its response headers).

### Inline content of `<head>`

Every document carries the start script in a nonced `<script>` of `<head>` (`START_SCRIPT`,
`app/lib/start.ts`); on a document rendered with the gate, the gate's script follows in the same
element (`GATE_SCRIPT`, `app/lib/gate.ts`), and a `<style>` element holds the gate's style rules
(`GATE_STYLE`). Their sizes at commit 0a94754, each compressed on its own as above; the elements are
those of `/skills` as served to a browser, with the intro seen and with the gate, over 20 responses
each, their nonce included. The nonce differs from one response to the next, so the compressed
sizes of the `<script>` elements change by a few bytes; the table gives the range over the 20:

| Content                                         |   Raw |        gzip |  Brotli |
| ----------------------------------------------- | ----: | ----------: | ------: |
| `START_SCRIPT`                                  |   955 |         514 |     410 |
| `GATE_SCRIPT`                                   | 1,228 |         648 |     513 |
| `GATE_STYLE`                                    |    41 |          58 |      42 |
| `<script>` element without the gate             | 1,005 |     551–558 | 439–449 |
| `<script>` element with the gate (both scripts) | 2,233 | 1,052–1,057 | 873–880 |
| `<style>` element with the gate                 |    56 |          69 |      51 |

Bytes. They are part of the HTML document, compressed with the rest of it, so neither `bundle-size`
nor Lighthouse's script transfer size counts them. Counted like a file, the start script would add
410 bytes of Brotli-compressed JavaScript to every page (90,050 bytes with the client entry's
89,640), and the two scripts 838 bytes to a document with the gate (90,478 bytes).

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
the other page) with each candidate framework, measured on 2026-12-08 in headless Chromium until the
network was idle, each file compressed on its own, inline scripts included. The method and the
candidates are described in [`decisions/0001-web-framework.md`](./decisions/0001-web-framework.md).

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

Measured with `curl` on the local stack, with a desktop Chrome user agent, `Accept-Encoding: br` and
the cookie that marks the intro as seen: the response headers of an HTML document (`/skills`, as the
website sends them, without a reverse proxy) take 9,824 bytes, of which the Content-Security-Policy
takes 9,080. One `https://*.google.<TLD>` source per country domain of Google in `img-src` and in
`connect-src` makes most of it ([`security.md`](./security.md#third-party-origins)); the
Brotli-compressed body of the same document, which holds the start script of `<head>`, is 3,693 to
3,698 bytes over 20 requests (the nonce differs from one to the next).

### Lighthouse

`pnpm --filter @jonathan-about/web lighthouse http://localhost:13728` with Chrome for Testing
158.0.8127.88 headless, Lighthouse 13.6.0 (`@lhci/cli` 0.16.1), mobile form factor (412x823 at
1.75), simulated throttling (150 ms round trip, 1.6 Mbit/s, CPU slowdown 4). Three runs per page;
the medians below. Every assertion passed: scores of at least 95, largest contentful paint (LCP)
under 2 s, cumulative layout shift (CLS) under 0.05, total blocking time (TBT, the lab proxy for
interaction to next paint) under 200 ms, and, on content pages, at most 100,000 bytes of script
transfer (90,584 bytes on every page).

| Page (intro seen)    | Performance | Accessibility | Best practices | SEO | LCP    | CLS | TBT   |
| -------------------- | ----------- | ------------- | -------------- | --- | ------ | --- | ----- |
| `/`                  | 100         | 100           | 100            | 100 | 759 ms | 0   | 0 ms  |
| `/skills`            | 100         | 100           | 100            | 100 | 757 ms | 0   | 0 ms  |
| `/projects`          | 100         | 100           | 100            | 100 | 761 ms | 0   | 0 ms  |
| `/projects/suretbon` | 100         | 100           | 100            | 100 | 761 ms | 0   | 3 ms  |
| `/education`         | 100         | 100           | 100            | 100 | 758 ms | 0   | 0 ms  |
| `/contact`           | 100         | 100           | 100            | 100 | 761 ms | 0   | 2 ms  |
| `/legal`             | 100         | 100           | 100            | 100 | 760 ms | 0   | 6 ms  |
| `/`, gate            | 100         | 100           | 100            | 100 | 756 ms | 0   | 12 ms |

The largest contentful paint is text in every case, painted with the first frame once the preloaded
font has arrived: the command field's placeholder on `/`, the heading of the first skill group on
`/skills`, the summary of the first project on `/projects`, the project's ASCII logo on
`/projects/suretbon`, the detail line of a qualification on `/education`, a contact address on
`/contact`, an item of the legal notice on `/legal`, and the sound button of the gate's controls on
the gate. Content pages load nothing of the intro: one script per page. The total blocking time of a
content page is at most 44 ms over the 21 runs (on `/legal`). The long tasks Lighthouse lists after
the first paint are tasks of the client entry, between 1.5 and 1.7 s in the simulation and 52 to 84
ms long. Before the first paint, 17 of the 21 runs have one or two tasks that Lighthouse attributes
to no script, 50 to 112 ms long, starting between 0.60 and 0.72 s; all but one end by the first
paint (one of 54 ms on `/projects` is under way at it).

The gate fetches the intro chunks once it is interactive, the page has loaded and the browser is
idle: Lighthouse counts three scripts of 218,193 bytes transferred (the client entry,
`intro-<hash>.js` with 21,194 bytes and `three-<hash>.js` with 106,415 bytes). Lighthouse lists the
two at a low network priority, like the client entry, requested 112 to 131 ms into the load, once
every request of the page (document, client entry, stylesheet, terminal font, icon) has completed.
The rain and trace faces start loading in the same idle callback (114 to 132 ms; 5,575 and 2,490
bytes). In Lighthouse's simulation the gate then has one long task after its first paint that
content pages do not have, of 51 to 75 ms at 1.98 to 2.06 s: total blocking time 0 to 12 ms over the
three runs, and time to interactive 1.46 to 1.51 s (0.75 to 1.25 s for `/` with the intro seen).
Measured directly in Chromium on 2026-12-09, with the CPU slowed down four times, on the chunks of
the website of commit 419f89a, evaluating the engine took 3 to 5 ms and three.js 14 to 28 ms, each
in a task of its own, none of them a long task.

### Interaction to next paint of connect and replay

Measured on 2026-12-09 on the local stack, with the image built from `apps/web/Dockerfile`, in
Chrome for Testing 158.0.8127.88 headless through Playwright: the "After the frame" columns and the
paragraph under the table on the website of commit fee56bf (the code of commit 64efaae), the "In the
interaction" columns earlier that day on the website of commit 419f89a changed to start the engine
in the task of the interaction. Both on Lighthouse's mid-range phone (412x823 at 1.75, touch, a
phone's user agent) with the CPU slowed down four times (Chrome DevTools Protocol
`Emulation.setCPUThrottlingRate`). An interaction's latency is the longest Event Timing entry with
its `interactionId` (`PerformanceObserver` of type `event`, `durationThreshold` 16), from the input
to the next paint, in steps of 8 ms. Ten interactions per case, each on a new page: connect on the
gate of `/skills`, by click and by Enter, once the idle prefetch had brought the engine
("prefetched") and with the engine's chunk held back until after the interaction ("not arrived");
replay on `/skills` with the intro seen, by the status bar's button and by the `replay` command,
first with the engine not loaded yet, then again with it loaded.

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

### Start of the application

Measured on 2026-12-10 on the local stack, with the image built from `apps/web/Dockerfile` at commit
0a94754, in Chrome for Testing 158.0.8127.88 headless through Playwright, on Lighthouse's mid-range
phone (412x823 at 1.75, touch, a phone's user agent) with the CPU slowed down as each row says
(Chrome DevTools Protocol `Emulation.setCPUThrottlingRate`): the time from the window's `load` event
to the start of the application (`window.jaStart.started`, which `ApplicationStart` sets once the
layout effects of the first commit of the document's content have run), on `/`, `/skills`,
`/projects`, `/projects/suretbon`, `/education`, `/contact` and `/legal`, three loads each, each in
a new browser context. A first visit gets the gate, whose takeover from its inline script
(`window.jaGate.ready`) comes in the same commit, 0 to 18 ms before the start; with the cookie that
marks the intro as seen, the document has no gate. The times are those of a script added to each
page that polls the flag every millisecond; each comes after the start by the tasks that run in
between, 2 to 311 ms here against the moment a setter of the flag records in the same load. The
host is shared with other work; no other browser run, Lighthouse run or timing ran on it meanwhile.

| CPU slowdown | Gate: min |   Median |      Max | Over 3 s | No gate: min |   Median |      Max | Over 3 s |
| ------------ | --------: | -------: | -------: | -------: | -----------: | -------: | -------: | -------: |
| none         |     13 ms |    33 ms |    48 ms |  0 of 21 |        12 ms |    36 ms |    50 ms |  0 of 21 |
| 4 times      |    128 ms |   215 ms |   639 ms |  0 of 21 |       106 ms |   182 ms |   281 ms |  0 of 21 |
| 6 times      |    197 ms |   342 ms |   525 ms |  0 of 21 |       209 ms |   281 ms |   412 ms |  0 of 21 |
| 10 times     |    408 ms |   549 ms | 1,892 ms |  0 of 21 |       364 ms |   502 ms | 1,164 ms |  0 of 21 |
| 20 times     |    933 ms | 1,554 ms | 2,917 ms |  0 of 21 |       817 ms | 1,152 ms | 1,959 ms |  0 of 21 |

The client entry has run by the `load` event; what remains is hydration. The inline script gives the
application 3 s (`START_TIMEOUT_MS`) before it lays the page out as without scripting, or, while the
gate shows, shows that page on the visitor's connect or skip
([`architecture.md`](./architecture.md#interactive-terminal)). None of these 210 loads took 3 s, and
the script gave up on none (`window.jaStart.failed` stayed false). With the CPU slowed down ten
times, the slowest took 1.9 s, one load of `/legal` with the gate, and every other load under 1.2 s;
with twenty times, the slowest took 2.9 s, on the gate of `/skills`. In a series measured just
before on the same build, with the poll alone, four of the 21 loads with the gate and the CPU slowed
down twenty times took 3.0 to 4.0 s by the poll, and the script gave up on none of them either.

### Browser tests

Run on 2026-12-10 in the order of CI's browser job, against the stack of the images built at commit
0a94754: the Studio tests, then the website in Firefox and WebKit in the Playwright image
(`test:e2e:container`), then the website in Chromium with the screenshots and the stack tests
(`test:e2e` with `E2E_BROWSERS=chromium,chromium-mobile`).

| Run                                                         | Tests | Result                 | Time     |
| ----------------------------------------------------------- | ----- | ---------------------- | -------- |
| Studio: extensions in Chromium                              | 7     | all passed             | 1.3 min  |
| Container: setup, Firefox and WebKit, desktop and phone     | 833   | 821 passed, 12 skipped | 14.5 min |
| Host: setup, Chromium desktop and phone, screenshots, stack | 432   | all passed             | 4.4 min  |

Each browser project runs 208 tests, 14 of them in `e2e/intro.spec.ts`; `setup` runs 1,
`screenshots` 7 and `stack` 8. The intro tests skip the intro or end it with Escape, except the
3-second still version, which plays to its end in Chromium on desktop. The 3 gate tests that send a
key press through the Chrome DevTools Protocol, its `keydown` before the application starts and its
`keypress` after, run in Chromium only; the 12 skipped tests are these in the Firefox and WebKit
projects. The browser tests of the engines, not run here, number 20 in Chromium for
`packages/intro` and 8 in each of Chromium, Firefox and WebKit for `packages/sound`.

The two revalidation tests (a change saved in Directus, and a list reordered in the Studio, each
shown by the website and then restored) took about one second each in each Chromium project.
