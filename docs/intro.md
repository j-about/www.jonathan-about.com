# Intro

The site opens with a 60-second title sequence, an original homage to the opening of a 1999 film:
digital rain, the name `JONATHAN ABOUT`, boot messages typed at a cursor, a grid of cycling digits
that traces the phone number `+33 1 83 64 45 80`, a dive into its last `0`, and a point of light
that blooms into the terminal. No footage, audio, title treatment, logo or proprietary typeface
of the film is used: every frame is drawn at run time from the faces of `packages/fonts`.

The engine lives in `packages/intro` (`@jonathan-about/intro`); its contract is
`packages/intro/src/types.ts`. Every duration, cue and text comes from `options.content`, resolved
by the website from Directus and turned into absolute times by `computeIntroTimeline` in
`packages/shared/src/intro/timeline.ts`. The engine contains no phase time of its own.

## Public API

| Export                                        | Purpose                                                                                                                                                 |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `startIntro(options)`                         | Starts the intro in `options.container` and returns an `IntroController`.                                                                               |
| `IntroOptions`                                | `container`, `content`, `reducedMotion`, `sound`, optional `seed`, `clock`, `renderer`, `showFps`, callbacks.                                           |
| `IntroController`                             | `skip()` (ends at once, calls `onComplete`), `destroy()` (releases everything, no callback), `renderer`.                                                |
| `IntroContent`, `IntroClock`, `IntroRenderer` | Types of the contract.                                                                                                                                  |
| `IntroPhaseId`                                | Phase numbers 1 to 10, re-exported from `@jonathan-about/shared/intro`.                                                                                 |
| `IntroContentError`, `IntroContentErrorCode`  | Thrown by `startIntro` when the content cannot make a sequence: `invalid-timing`, `empty-title`, `no-digit`, `dive-digit-out-of-range`, `invalid-seed`. |
| `@jonathan-about/intro/fixtures/seed-content` | `SEED_CONTENT` (the Directus seed values, 59 830 ms in all) and `SEED_FIXTURE_SEED` (1999), for tests.                                                  |

`seed` must be an integer from 0 to 2³² − 1; without one, each play draws a random seed. A given
seed and content always produce the same frames.

## Integration

```ts
const { startIntro, IntroContentError } = await import('@jonathan-about/intro');
try {
	const intro = startIntro({
		container, // empty, position: fixed; inset: 0, above the page
		content, // IntroContent resolved from Directus
		reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
		sound, // the website's SoundEngine, or null
		showFps: new URL(location.href).searchParams.has('fps'),
		onPhaseChange: (phase) => announce(phase), // aria-live region outside the container
		onComplete: () => container.remove(),
	});
	skipButton.onclick = () => intro.skip();
} catch (error) {
	if (!(error instanceof IntroContentError)) throw error;
	container.remove(); // show the page without the intro
}
```

- The engine appends one `<canvas aria-hidden="true">` to the container (and, with `showFps`, an
  `aria-hidden` frame-rate overlay at the top right); the still version appends an `aria-hidden`
  block of text. It empties the container when it ends; the website removes the container in
  `onComplete`. The Skip button and the live region stay outside.
- The canvas is opaque black until phase 10, where its CSS opacity falls to 0 so that the page
  underneath appears (the website shows the page under it from the start of phase 10). The opacity
  is set through the CSSOM (`style.opacity`), which a CSP without `'unsafe-inline'` allows.
- Sound: the website calls `powerOn()` on connect, `unlock()` on interactions,
  `setSuspended(document.hidden)` and `setReducedMotion()`. The intro calls `startHum()` when it
  starts, `tick()` for each burst of typed characters, and `crackle(ms)` at the start of phase 6,
  at every cut, and once from the close-up of phase 7 to the tunnel peak. It never stops the hum:
  after a skip or the end, the hum goes on.
- Fonts: when the page includes `@jonathan-about/fonts/fonts.css`, the engine loads the three
  faces with `document.fonts.load`; otherwise it registers them from the package's file URLs with
  the `FontFace` API. Frames stay black until the faces are loaded and the glyphs prepared (the
  timeline runs meanwhile; see [Preparation](#preparation)).
- `onPhaseChange` receives 1 to 10 in order. The still version reports 3 (the name), then 5.
- `destroy()` is for unmounting without completion (navigation, hot reload).

### On the website

`apps/web` follows the snippet with these differences
([architecture](./architecture.md#gate-and-intro)):

- The engine is imported by `INTRO_LOADER` (`app/lib/intro-loader.ts`) through the intro host
  (`app/lib/intro-host.ts`), which calls `startIntro` only once the frame after the click or key
  press has been presented and the engine has loaded, so that its synchronous start (the WebGL
  context and renderer, the layout, the plan) is not part of the interaction. A skip before that
  ends the intro without starting the engine. On the gate, the host fetches the engine's chunks when
  the browser is idle, through module preloads of low fetch priority.
- The container is the gate's stage, `aria-hidden`, under the gate's `Skip intro` and sound toggle;
  when the intro ends, the gate is removed with its stage.
- `onPhaseChange` does not announce phases. At phase 10 it sets `data-intro-reveal` on `<html>`,
  which makes the gate transparent and shows the terminal, inert, under the fading canvas; at the
  end focus moves to the main area and the page title is announced.
- The engine is loaded by the website's client entry. When the entry fails to load or to run, or the
  application has not started 3 s after the page has loaded (`app/lib/start.ts`), the gate's inline
  script shows the page for connect as for a skip, and the engine never loads: no intro and no
  sound.

The end of the intro on the website, captured in Chromium at 1280 × 800 on `/skills` (WebGL on
SwiftShader; times from the click on connect, the engine starting about 60 ms after it):

| Time      | What shows                                                                                               |
| --------- | -------------------------------------------------------------------------------------------------------- |
| 56 544 ms | Phase 9: black, with `Skip intro` (focused) and the sound toggle over it; the terminal hidden.           |
| 58 720 ms | Phase 10 reported: `data-intro-reveal` set, the gate transparent, the terminal visible under the canvas. |
| 59 000 ms | The point of light has bloomed into a flare with its horizontal streak; the canvas is still opaque.      |
| 59 484 ms | Canvas opacity 0.69: the terminal of `/skills` shows through the fading glow, in its final place.        |
| 59 746 ms | Canvas opacity 0.15: the terminal almost at full brightness, the gate's controls still on top.           |
| 59 930 ms | `onComplete`: the gate removed, focus on `main#content`, `Skills \| Jonathan About` announced.           |

No layout shift was recorded from the click to the end, and the terminal does not move between the
last frames and the page. Without WebGL (`getContext` returning `null` for WebGL) the Canvas 2D
version plays the cross-fade in place of the dive (at 52 654 ms, a soft green glow over the large
digits) and ends the same way: canvas opacity 0.76 at 59 437 ms, 0.28 at 59 666 ms, 0 at 59 902 ms,
the page at 59 906 ms.

## Architecture

```
content ─► computeIntroTimeline ─► createIntroPlan(content, layout, seed) ─► IntroPlan
clock ─► t ─► phaseAt(timeline, t) ─► FrameComposer(plan).compose(t, list) ─► DisplayList
DisplayList ─► WebGL renderer (three.js), or Canvas 2D renderer
```

- **Sequencer** (`src/sequencer/`): pure functions of (plan, time). `plan.ts` builds the plan once
  per layout: rain columns and drops (`rain.ts`), letter cues of the name (`title.ts`), typing
  bursts and cursor (`terminal.ts`), framings, lock schedule, close-up and tunnel (`trace.ts`),
  bloom (`bloom.ts`) and the sound cues. Randomness comes from Mulberry32 and integer hashes of
  the seed; `Math.random` is never used. `phase.ts` finds the phase without allocating.
- **Layout** (`src/layout.ts`, `src/device.ts`): cell sizes, title placement, cursor position,
  digit grid and pixel ratio from the viewport.
- **Display list** (`src/render/display-list.ts`): `FrameComposer` writes the frame at `t` into
  preallocated typed arrays (glyph instances with position, size, glyph, colour, glow and kind,
  plus the tunnel, bloom, grille and opacity parameters). Both animated renderers draw from it.
- **WebGL renderer** (`src/render/webgl/`): one `InstancedBufferGeometry` of glyph quads with a
  GLSL 3 `RawShaderMaterial`, additive blending, and a signed-distance-field atlas
  (`DataTexture`, `RedFormat`) built from the font faces through a 2D canvas once they are loaded
  ([Preparation](#preparation)); the katakana of the rain are mirrored in the atlas. The shader
  adds the glow, the aperture grille and the RGB fringe of the close-ups. Full-screen passes draw
  the tunnel and the bloom. Instance buffers use `DynamicDrawUsage` with update ranges, so a frame
  uploads only what it uses. `dispose()` releases the geometries, materials, textures and the
  `WebGLRenderer`, and removes the canvas. three.js is imported by name from `three`, so the build
  keeps only what the renderer uses.
- **Canvas 2D renderer** (`src/render/canvas2d/`): glyphs copied from sprite sheets rasterised
  with their glow for each set of text sizes and pixel ratio; a cross-fade to a soft glow in place
  of the dive.
- **Still version** (`src/render/reduced-motion/`): DOM text, the name for 1.2 s, then the boot
  messages one under the other, 3 s in all, then `onComplete`.
- **Engine** (`src/engine.ts`): the `requestAnimationFrame` loop, the clock, the renderer choice
  (WebGL; Canvas 2D when WebGL is missing, fails or loses its context), the preparation of the
  renderer, relayout on resize (`ResizeObserver`), sound cues and the single end that releases
  everything.

The frame loop allocates nothing: the plan, the display list, the cue arrays and the opacity
strings are built in advance, and the shaders read uniforms updated in place.

### Timing

Times are measured from the `startIntro` call (the visitor's click on connect). With the seed
content the phases start at 0, 2 000, 6 800, 10 600, 17 650, 24 930, 49 330, 50 130, 56 830 and
58 630 ms, and the intro ends at 59 830 ms; phase 5 lasts as long as its three messages (7 280 ms),
which moves phases 6 to 10 1.83 s later than the reference.

Rain heads advance one whole cell at a time at 24 cells per second (± 10 % between columns), so
the rain moves in 24 steps per second whatever the display rate.

### Preparation

Once the faces are loaded, the engine has its renderer prepare the glyphs. The preparation is a
series of steps (`src/render/time-slicing.ts`) run in slices: a slice runs steps until 8 ms have
passed, finishing the step under way, then yields to the event loop by posting the next slice as a
task of the normal priority of ordinary tasks: with `scheduler.postTask` at the `user-visible`
priority, or as a message on a new `MessageChannel` where the browser has no `scheduler.postTask`.
The first slice runs in a later task than the one that created the engine, and the input, animation
frames and rendering that fall due meanwhile run between slices; with the 4× slowdown, frames come
about every 20 ms during the slices (see
[Responsiveness during the preparation](#responsiveness-during-the-preparation)). The continuations
of `scheduler.yield()` would not leave them that room in Chromium, which runs them ahead of
rendering until rendering has waited about 100 ms. No timer is involved, so the paused page clock of
the browser tests does not hold the preparation back; as `performance.now()` does not advance on
that clock, the preparation then runs in a single slice.

Meanwhile the frame loop goes on at the current intro time and draws black frames, as before the
faces are loaded: the timeline is not shifted, as the intro time keeps running, and once the glyphs
are ready the frame at a given time is again a function of the plan and that time only.

- **WebGL**: the first step submits the programs of the glyph, tunnel and bloom materials for
  compilation (`WebGLRenderer.compile`, which does not wait for the link), so that the GPU process
  compiles them while the atlas is built. Each of the next steps rasterises one glyph in a 2D
  canvas, computes its distance field and copies it into its cell, whose place was fixed before the
  first step; with the seed content that is 131 steps (77 rain glyphs, 42 terminal characters, the
  cursor block and 11 trace characters) for a 2048 × 640 atlas. The atlas is then uploaded in a
  task of its own with one `initTexture` call (one allocation, one `texSubImage2D` and the
  mipmaps), so that the first frame drawn with the glyphs uploads nothing; the ring measured on the
  trace `0` takes effect at the next layout.
- **Distance field** (`src/render/sdf.ts`): the exact Euclidean distance transform
  (Felzenszwalb–Huttenlocher) runs only on the part of a cell that the encoded range can reach:
  the bounding box of the ink grown by that range for the distances outside the glyph, and by one
  pixel for the distances inside it. Lines that hold a single value are skipped. Positions stay
  cell coordinates, so every byte equals the transform of the whole cell, in about half the time
  for a 192-pixel trace cell.
- **Canvas 2D**: one step per sprite sheet (six rain bands, the rain head, the title and message
  sizes, and three trace sheets), each in a slice of its own, because Blink (Chromium) finishes
  drawing into a canvas at the end of the task, outside the time a slice measures; WebKit finishes
  it later (see [Known limits](#known-limits)). When a resize changes the text sizes or the pixel
  ratio during the preparation, the sheets are built again for the new sizes. Once they are ready, a
  resize that changes those sizes rebuilds them at once, in the frame that applies the new layout; a
  resize that changes neither keeps them.
- **Cancellation**: each renderer owns an `AbortController` that its `dispose()` aborts. The
  preparation then stops before its next slice and rejects with an `AbortError`, which the engine
  ignores; nothing of it is uploaded or kept. Skip, `destroy()`, the end of the sequence and the
  switch to Canvas 2D after a lost WebGL context all dispose of the renderer. When the WebGL
  preparation fails, the engine reports the error and prepares Canvas 2D instead.
- The engine's `ready` promise, which the harness awaits, resolves once the glyphs are ready or
  the intro has ended.

## Device adaptation

`deviceProfile` (`src/device.ts`) sorts the device into a tier:

| Tier      | When                                                               | Pixel ratio cap | Rain columns |
| --------- | ------------------------------------------------------------------ | --------------- | ------------ |
| `desktop` | otherwise                                                          | 1.5             | × 1          |
| `mobile`  | coarse primary pointer, or smallest side under 600 CSS px          | 1               | × 0.8        |
| `low`     | `hardwareConcurrency` ≤ 2 or `deviceMemory` ≤ 2 GiB (when exposed) | 1               | × 0.75       |

The pixel ratio is also capped so that a frame never exceeds about 4.2 million rendered pixels.
The rain cell height is a 26th of the viewport height (14 to 46 CSS px) and the column pitch is
0.74 cell divided by the density, so a 1280 × 720 window gets 62 columns and a 390 × 844 phone 12.
Columns follow the CSS width, and the device pixel ratio sets only the resolution: glyphs keep
their size on high-density screens while the rendering stays within the cap. On portrait screens
the digit sizes of phase 6 refer to a 4:3 frame, so the last framings still show several digits.

The name keeps the composition of the shot list at every size: one line, centred, one empty cell
between letters and three between words (`titleCells` in `src/content.ts`, `layoutTitle` in
`src/layout.ts`). Its cell pitch is the rain column pitch when the line fits in 90 % of the width
at that pitch, and the letters then sit on rain cells (20.5 CSS px on the 1280 × 720 window).
Otherwise the pitch shrinks until the line takes 90 % of the width, and the em size of the letters
follows: with the seed name, 27 cells, the pitch is 13 px on the 390 × 844 phone and 10.7 px at
320 × 568, where the letters are 17.8 px, above the 14 px of the smallest boot messages. The Studio
accepts at most 17 characters in `title_text` (`INTRO_TITLE_MAX_CHARACTERS` of
`@jonathan-about/shared/intro`), which make at most 33 cells: at 320 × 568 their letters are
14.6 px, and 18 characters, 35 cells, would make them 13.7 px. `test/title-limit.test.ts` reads that
limit from the versioned schema and checks it with `computeLayout`. A profile name of more than 17
characters, which stands for an empty `title_text`, is not refused: the Studio's intro preview warns
about it ([content model](./content-model.md#intro_settings)). The still version sets the name on
one line at 3.4 % of the width (16 to 40 px), or smaller when its line would take more than 90 % of
the width. Each word is an inline block in a line that may wrap: when user styles add the WCAG text
spacing and the line no longer fits the width, it wraps between words first and, inside a word wider
than the screen, between letters, so no letter leaves the screen (`e2e/still-title.spec.ts` in the
harness, `apps/web/e2e/intro.spec.ts` in every browser).

## Hidden tab

While the tab is hidden the engine cancels its animation frame and draws nothing. The timeline
stays on wall time: when the tab is visible again, the next frame is the one due at that moment,
and if the intro should have ended meanwhile, it ends and calls `onComplete`.

Reasons for wall time rather than a timeline that stops while hidden:

- The intro is a gate in front of the content. A visitor who leaves the tab for a minute comes
  back to the site, not to the middle of a title sequence they have already half-watched.
- Every frame is a pure function of (plan, time), so resuming at any time costs a single frame;
  nothing accumulates that would need replaying.
- The website suspends the sound engine while the tab is hidden, and the hum resumes in step with
  the picture. Cues that fell due while hidden are not replayed: a tick more than 120 ms late is
  dropped, and a crackle is shortened by its delay and dropped when under 80 ms remain, so the
  return is not a burst of queued sounds.
- Browsers already stop animation frames in hidden tabs; a stopped clock would also make
  `options.clock` and the engine disagree about elapsed time, which wall time avoids.

The cost is that a short absence skips part of the sequence; `replay` plays it again.

## Flashes (WCAG 2.3.1)

The general flash threshold applies: a flash is a pair of opposing changes of at least 10 % of
the maximum relative luminance where the darker state is below 0.80, and no area of 341 × 256 CSS
px on a 1024 × 768 screen may flash more than three times in any one second. The thresholds are
the constants of `src/sequencer/flash.ts`.

### By construction

- **Cycling digits (phase 6 on).** Each grid cell keeps one colour and changes only its shape.
  The brightest cycling colour has a relative luminance of about 0.136, and digit strokes cover
  at most 70 % of an area, so an area's mean can move by at most 0.136 × 0.70 ≈ 0.095 when every
  digit in it changes, below the 0.10 step. Cycling also slows as digits grow (from a 60 ms to a
  150 ms period). A digit that locks brightens once, then settles over 450 ms: one smooth change.
- **Letters of the name (phase 3).** Each letter toggles three times within 240 ms, at least
  120 ms apart, and a letter cell covers less than 2 % of the reference area; the letters start
  at scattered moments.
- **Rain.** Glyphs change shape at constant brightness and heads move one cell at a time; the
  trails fade out smoothly at the start of phase 3.
- **Cuts.** Each hard cut of phase 6 and the cut into phase 7 is a single step. With the seed
  content the closest two cuts are 1.5 s apart, so no one-second window holds more than one cut.
  The cut times are content: after moving cuts closer than half a second apart in Directus,
  re-run the frame-capture test.
- **Tunnel and bloom.** The tunnel brightness rises once to its peak and falls once as the walls
  slide outward; along the walls, the streaks carry a ±15 % brightness wave travelling at about
  1.2 Hz, which moves an area's mean very little. The bloom rises once and fades into the
  terminal.
- **Cursor and text.** The blinking cursor is a single cell.

### Measured

`e2e/flash.spec.ts` renders the whole WebGL sequence (seed content, seed 1999) at 1024 × 768,
one frame every 1000/60 ms on a manual clock: 3 590 frames. For each frame it computes the
relative luminance of every pixel (times the layer opacity), then the mean of 108 areas of
341 × 256 px placed every 64 px (the last row and column flush with the edges) with a
summed-area table. `e2e/support/flash-analysis.ts` counts transitions with hysteresis: a change of
at least 0.10 from the last extreme, the darker side below 0.80; flashes in a window are half the
transitions in it. The results are in `docs/measurements/intro-flash.json`:

| Phase | Largest change of an area's mean between two frames |
| ----- | --------------------------------------------------- |
| 1     | 0.0025                                              |
| 2     | 0.0035                                              |
| 3     | 0.0032                                              |
| 4     | 0.0044                                              |
| 5     | 0.0188                                              |
| 6     | 0.1211 (hard cuts)                                  |
| 7     | 0.1792 (cut into the close-up)                      |
| 8     | 0.0346                                              |
| 9     | 0                                                   |
| 10    | 0.0165                                              |

At most 3 transitions fall in any one-second window (from 50 767 ms, during the dive), which is
1 flash per second; the limit is 3. The test fails above 3 flashes per second in any area.

## Screenshots

`e2e/screenshots.spec.ts` takes the screenshots on a deterministic clock (Playwright `page.clock`,
then a draw at the exact time) at moments computed from `computeIntroTimeline` with the seed
content and seed 1999. They are committed under `packages/intro/e2e/__screenshots__/` as
reference images and were reviewed by eye against the description of each phase; the test checks
the renderer and the reported phase, not the pixels.

### WebGL, 1280 × 720 (`webgl-1280x720/`)

| File                           | Time (ms) | Comparison with the description                                                                                                    |
| ------------------------------ | --------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `01-p1-mid.png`                | 1 000     | Rain starting from black: about a third of the columns have entered from the top edge. Matches.                                    |
| `02-p2-mid.png`                | 4 400     | Full rain, pale mint heads, trails fading to dark green, some columns idle. Matches.                                               |
| `03-p3-letters-in-end+200.png` | 8 600     | Rain gone; `JONATHAN ABOUT` complete, centred, one empty cell between letters, three between words. Matches.                       |
| `04-p4-mid.png`                | 14 125    | Black with one pale mint block cursor about 6 % from the left and 20 % from the top. Matches.                                      |
| `05-p5-message1-typing.png`    | 18 160    | `Call trans opt: received.` typed so far at the cursor position, cursor after the last character. Matches.                         |
| `06-p5-message3-hold.png`      | 24 180    | `The Matrix has you...` alone on the cleared screen, cursor after it. Matches.                                                     |
| `07-p6-start+100.png`          | 25 030    | Hard cut to a full-screen grid of small digits, about 50 columns × 21 rows; top edge blank. Matches.                               |
| `08-p6-cut1+150.png`           | 30 480    | Closer framing, columns in blocks of four, nothing locked yet (first lock 1.5 s later). Matches.                                   |
| `09-p6-first-lock+200.png`     | 32 030    | `+` and the first `3` locked along the top edge at their final positions, the rest blank. Matches.                                 |
| `10-p6-cut2+150.png`           | 32 980    | Closer framing, larger digits, `+ 3` at the top. Matches.                                                                          |
| `11-p6-cut3+150.png`           | 35 480    | Closer; `+33` and a `4` locked with blanks between them. Matches.                                                                  |
| `12-p6-cut4+150.png`           | 40 980    | Digits about a sixth of the height, `33 … 4 4 … 0` locked and glowing; grille starts to show. Matches.                             |
| `13-p6-cut5+150.png`           | 43 480    | Closer; `64 4 … 0` locked, phosphor stripes visible on the large digits. Matches.                                                  |
| `14-p6-cut6+150.png`           | 44 980    | `4 … 80` at the top, digits about 30 % of the height, grille visible. Matches.                                                     |
| `15-p6-last-lock+150.png`      | 47 480    | `45 80` all locked, about 40 % of the height, bright with the grille. Matches.                                                     |
| `16-p7-mid.png`                | 49 730    | Extreme close-up of `5 80` (the target and the two digits before it): grille, slight RGB fringe, glow. Matches; the moiré is mild. |
| `17-p8-dive.png`               | 51 480    | Halfway to the peak: the ring of the `0` opens into a tunnel of vertical stripe walls. Matches.                                    |
| `18-p8-peak.png`               | 52 830    | Brightest frame: mint scanline streaks converging on a dark centre, within the tunnel palette. Matches.                            |
| `19-p8-end-100.png`            | 56 730    | The walls have slid out of the frame; the centre has opened to black. Matches.                                                     |
| `20-p9-mid.png`                | 57 730    | Black. Matches.                                                                                                                    |
| `21-p10-start+300.png`         | 58 930    | Cool-white point slightly right of centre blooming into a flare with a horizontal streak. Matches.                                 |
| `22-p10-end-100.png`           | 59 730    | The glow has resolved; the page underneath (the harness's stand-in terminal) shows through the fading layer. Matches.              |

### Canvas 2D, 1280 × 720 (`canvas2d-1280x720/`)

| File                           | Time (ms) | Comparison with the description                                                                  |
| ------------------------------ | --------- | ------------------------------------------------------------------------------------------------ |
| `01-p1-mid.png`                | 1 000     | Same rain onset as WebGL (same plan). Matches.                                                   |
| `03-p3-letters-in-end+200.png` | 8 600     | Name complete and centred, as WebGL. Matches.                                                    |
| `05-p5-message1-typing.png`    | 18 160    | Same partial message and cursor. Matches.                                                        |
| `09-p6-first-lock+200.png`     | 32 030    | `+ 3` locked over the grid. Matches.                                                             |
| `12-p6-cut4+150.png`           | 40 980    | `33 … 4 4 … 0` locked with glow, blocks of four; no aperture grille (WebGL only).                |
| `16-p7-mid.png`                | 49 730    | Close-up of `5 80` with glow; no grille, fringe or moiré (WebGL only).                           |
| `18-p8-peak.png`               | 52 830    | Cross-fade in place of the dive: a soft green glow at its brightest. As specified for Canvas 2D. |
| `19-p8-end-100.png`            | 56 730    | Glow faded to black. Matches.                                                                    |
| `21-p10-start+300.png`         | 58 930    | Point of light with a horizontal streak. Matches.                                                |

### Still version, 1280 × 720 (`reduced-motion-1280x720/`)

| File                  | Time (ms) | Comparison with the description                                                      |
| --------------------- | --------- | ------------------------------------------------------------------------------------ |
| `01-name.png`         | 600       | `JONATHAN ABOUT` centred, static. Matches.                                           |
| `02-message1.png`     | 1 300     | First boot message, complete, at the cursor position; no typing, no cursor. Matches. |
| `03-all-messages.png` | 2 900     | The three messages one under the other; the version ends at 3 000 ms. Matches.       |

### Phone, 390 × 844 (`webgl-390x844/`, device pixel ratio 3, rendered at 1)

| File                           | Time (ms) | Comparison with the description                                                   |
| ------------------------------ | --------- | --------------------------------------------------------------------------------- |
| `01-p1-mid.png`                | 1 000     | 12 rain columns in all (62 on the desktop window), four already started. Matches. |
| `03-p3-letters-in-end+200.png` | 8 600     | Name on one line across 90 % of the width. Matches.                               |
| `05-p5-message1-typing.png`    | 18 160    | Partial first message at the cursor position, smaller text. Matches.              |
| `11-p6-cut3+150.png`           | 35 480    | Grid in blocks of four, a `4` locked at the top. Matches.                         |
| `15-p6-last-lock+150.png`      | 47 480    | `5 80` locked with the grille; several digits still fit the width. Matches.       |
| `16-p7-mid.png`                | 49 730    | Close-up of `5 80`. Matches.                                                      |
| `18-p8-peak.png`               | 52 830    | Tunnel at its peak; the finer stripes show a slight moiré. Acceptable.            |
| `21-p10-start+300.png`         | 58 930    | Bloom with its horizontal streak. Matches.                                        |

### Smallest supported screen, 320 × 568 (`webgl-320x568/`, device pixel ratio 2, rendered at 1)

| File                           | Time (ms) | Comparison with the description                                                               |
| ------------------------------ | --------- | --------------------------------------------------------------------------------------------- |
| `03-p3-letters-in-end+200.png` | 8 600     | `JONATHAN ABOUT` on one line across 90 % of the width, centred, letters about 18 px. Matches. |

## Frame times

`e2e/frame-times.spec.ts` plays the whole WebGL sequence at 1280 × 720, device pixel ratio 1, on
the real clock with the CPU slowed 4× (`Emulation.setCPUThrottlingRate`). It records the interval
between frames and the main-thread work of each frame (composing the display list and submitting
the draw) and writes `docs/measurements/intro-frame-times.json`. This is a regression baseline,
not a gate: headless Chromium renders WebGL with SwiftShader on the CPU, so the intervals measure
software rasterisation, not a GPU. The 60 fps check on a mid-range laptop is manual: it is the last
section of Jonathan's manual checklist,
[Intro frame rate on a mid-range laptop](./accessibility.md#intro-frame-rate-on-a-mid-range-laptop).

| Phase | Interval p50 | p95   | p99   | max   | Work p50 | Work p95 | Work max |
| ----- | ------------ | ----- | ----- | ----- | -------- | -------- | -------- |
| 1     | 17.1         | 50.9  | 94.6  | 94.6  | 1.6      | 4.9      | 25.8     |
| 2     | 62.2         | 128.4 | 209.7 | 209.7 | 2.2      | 7.2      | 9.1      |
| 3     | 24.3         | 89.5  | 113.8 | 113.8 | 1.3      | 6.9      | 14.0     |
| 4     | 16.7         | 19.7  | 27.3  | 38.4  | 0.6      | 2.3      | 15.7     |
| 5     | 16.7         | 20.9  | 27.8  | 31.2  | 0.7      | 2.2      | 9.4      |
| 6     | 55.4         | 106.5 | 141.9 | 177.7 | 1.0      | 5.3      | 14.6     |
| 7     | 73.9         | 85.1  | 85.1  | 85.1  | 1.5      | 7.1      | 7.1      |
| 8     | 46.3         | 121.5 | 179.1 | 353.1 | 1.1      | 6.4      | 271.5    |
| 9     | 16.7         | 21.7  | 25.7  | 29.0  | 0.1      | 1.1      | 5.3      |
| 10    | 17.0         | 23.6  | 42.8  | 42.8  | 0.8      | 5.8      | 25.6     |
| All   | 17.5         | 85.2  | 127.6 | 353.1 | 0.8      | 4.2      | 271.5    |

Milliseconds; 1 831 frames, one recorded run in the Chromium of the Playwright image (159.0.8154.6);
the numbers vary from run to run. Main-thread work stays under 8 ms at p95 in every phase, so the
long intervals of phases 2, 3, 6, 7 and 8 come from SwiftShader filling many glowing glyphs, large
digits and full-screen passes. In phase 1 the longest intervals, 95 ms in this run and 64 to 165 ms
in five runs, are those of the start, while the faces are loaded and the glyphs prepared (see
[Responsiveness during the preparation](#responsiveness-during-the-preparation)). One frame of
phase 8 takes far more work than the others: 272 ms in this run, 79 to 323 ms in five runs; stepping
through the whole sequence on the manual clock with the same slowdown, no frame takes more than
30 ms of work.

### Responsiveness during the preparation

`e2e/preparation.spec.ts` starts the intro ten times per renderer at 1280 × 720 on the real clock
with the CPU slowed 4×: five times without any input, then five times while a key is pressed every
50 ms through `Input.dispatchKeyEvent`, so that the key events are trusted and timed like real ones.
It records the animation-frame callbacks, the tasks over 50 ms (Long Tasks API) and the duration of
every keydown (Event Timing, which reports none under 16 ms), and writes
`docs/measurements/intro-preparation.json`. The creation task is the one that calls
`createIntroEngine`; the preparation runs from its end to `ready`; a long task counts as a frame
when an animation-frame callback ran in it. The frame gap is the longest time without an
animation-frame callback until the first one after `ready`, counted from the end of the creation, or
from the first yield of the preparation, after which its slices run between frames.

The test fails when, in the median start without input, the gap from the first yield reaches 100 ms:
Chromium holds rendering back about that long behind the continuations of `scheduler.yield()`, with
which the same starts got 3 to 5 frames per preparation and gaps of 105 to 126 ms from the first
yield (one run). A median rather than the longest start keeps a start slowed down by other processes
on the machine from failing the test.

| Renderer  | Input | Preparation | Creation task over 50 | Preparation tasks over 50 | Tasks over 50 after ready | Frames | Frame gap | From the first yield |
| --------- | ----- | ----------- | --------------------- | ------------------------- | ------------------------- | ------ | --------- | -------------------- |
| WebGL     | none  | 309–608     | 88–155 (5 of 5)       | none                      | 52 (1 of 5)               | 17–31  | 41–100    | 34–54 (median 38)    |
| WebGL     | keys  | 295–651     | 93–113 (5 of 5)       | none                      | 59 (1 of 5)               | 17–32  | 36–69     | 23–69                |
| Canvas 2D | none  | 203–317     | none                  | none                      | none                      | 12–14  | 28–69     | 26–36 (median 28)    |
| Canvas 2D | keys  | 250–362     | none                  | none                      | none                      | 14–16  | 33–67     | 28–35                |

| Renderer  | Keydowns | Longest keydown | Longest keydown after ready |
| --------- | -------- | --------------- | --------------------------- |
| WebGL     | 44       | 48              | 144                         |
| Canvas 2D | 28       | 56              | 688                         |

Milliseconds, one recorded run in the Chromium of the Playwright image (159.0.8154.6). Frames and
keydowns are those of the preparation, the keydowns being those whose time stamp falls in it; the
duration of a keydown runs from the key press to the next frame presented. Between slices, frames
come about every 20 ms. In 16 of the 20 starts, the longest gap counted from the end of the creation
falls before the first yield, between the first two frames of the new canvas, while the faces are
loaded, when nothing of the preparation runs; in the other 4 it falls during the slices and equals
the longest gap counted from the first yield. No task or frame of the preparation reaches 50 ms in
this run, and no keydown during it takes more than 56 ms. The longest task of the start is the
creation of the WebGL engine (the WebGL context, the first run of the engine and three.js code, and
the plan), in the task that calls `startIntro`. In the second after `ready`, Canvas 2D keydowns take
up to 688 ms although no task reaches 50 ms then: their duration waits for the next frame presented,
which headless Chromium presents late with Canvas 2D.

The numbers vary from run to run, the more so as other work shared the machine. Over seven runs
(35 starts per renderer and input), the WebGL preparation took 0.29 to 0.95 s and the Canvas 2D one
0.20 to 0.71 s; the WebGL creation task took 82 to 298 ms, and under 50 ms (no long task) in 13 of
70 starts; in the median start without input, the gap from the first yield was 30 to 67 ms with
WebGL and 28 to 43 ms with Canvas 2D, and 110 and 63 ms in the longest start. Tasks and frames of
the WebGL preparation over 50 ms, up to 95 and 101 ms, appeared in four runs, none with Canvas 2D.
The longest keydown during the preparation was 48 to 176 ms per run with WebGL and 32 to 320 ms with
Canvas 2D. In the busiest runs, one start with key presses per renderer went 254 ms (WebGL) and
359 ms (Canvas 2D) without a frame.

## Bundle

`pnpm --filter @jonathan-about/intro measure:bundle` builds the package in Vite library mode in
memory (nothing is written) and prints the size of the chunk, here on 2026-12-17 at commit 516da18:

| Chunk `intro.js`                    | Raw     | gzip    | brotli  |
| ----------------------------------- | ------- | ------- | ------- |
| As built (three font files inlined) | 721 979 | 183 625 | 151 352 |
| Without the inlined fonts           | 695 956 | 162 345 | 131 692 |

Bytes. Library mode inlines the three WOFF2 files as data URLs; the second line replaces each of
them with a short file name. Neither line is the code the website loads: in library mode with the ES
format, Vite minifies without removing line breaks and indentation and keeps the `/* @__PURE__ */`
annotations, while the website's client build (`apps/web/vite.config.ts`) minifies fully, emits the
fonts as separate files and splits the engine into `intro-<hash>.js` and `three-<hash>.js`. The
sizes of these two chunks are in [Intro chunks](./measurements.md#intro-chunks). Most of the code is
three.js (`WebGLRenderer` and its dependencies).

## Harness and tests

```sh
# Unit tests (sequencer, content, title layout, still title size, distance field, glyph atlas,
# time slices, flash analysis, report layout): Vitest
pnpm --filter @jonathan-about/intro test
pnpm --filter @jonathan-about/intro typecheck

# Development harness on http://127.0.0.1:4318/
pnpm --filter @jonathan-about/intro harness
#   ?renderer=webgl|canvas2d|reduced-motion  ?fps  ?seed=<integer>  ?autostart=0
#   ?clock=manual  ?capture  ?webgl=0  ?perf  ?sound=real  ?title=<text>

# Browser tests (Chromium only; they start the harness, and write the screenshots and measurements)
CHROMIUM_EXECUTABLE_PATH=/path/to/chrome pnpm --filter @jonathan-about/intro test:browser
# The same tests in the Chromium of the pinned Playwright image (Docker)
pnpm --filter @jonathan-about/intro test:browser:container
```

The harness is a Vite root of its own (`packages/intro/harness`) that no production build
includes. It starts the intro full-viewport over a stand-in page with the seed content and logs
the sound cues; `window.introHarness` gives the tests control of the start, the clock and frame
capture.

| Spec                  | Checks                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `screenshots.spec.ts` | The five screenshot sets above, with the renderer and the phase at each moment.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `flash.spec.ts`       | Frame capture of the whole sequence at 1024 × 768; at most 3 flashes per second in every area.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `frame-times.spec.ts` | Frame-time baseline with 4× CPU slowdown.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `preparation.spec.ts` | Long tasks, gaps between animation frames and keydown durations while the glyphs are prepared, with 4× CPU slowdown; in the median start without input, frames under 100 ms apart from the first yield of the preparation.                                                                                                                                                                                                                                                                                                                                                                           |
| `engine.spec.ts`      | Sound cues (hum once, ticks, one crackle per cut, the dive crackle, no `powerOn` or `stopHum`); skip; the WebGL context lost when a run ends; nothing drawn or played while hidden and wall time on return; Canvas 2D without WebGL and after a lost context; a WebGL preparation that yields to the event loop more than twice, in slices under 150 ms with 4× CPU slowdown, and uploads the atlas once; a skip at the first or the fifth yield of the WebGL or the Canvas 2D preparation that stops it without an error; Canvas 2D after a context lost or a failure during the WebGL preparation. |
| `still-title.spec.ts` | The still name at 320 × 568 for the seed title and the longest one-word and two-word titles the Studio accepts: on one line, and with the WCAG text spacing every letter on the screen, in reading order.                                                                                                                                                                                                                                                                                                                                                                                            |

This project runs in Chromium only: the screenshots and the frame-rate measurements are Chromium's
by definition, and the measurements slow the CPU through the Chrome DevTools Protocol. Firefox and
WebKit play the intro in the website's browser tests (`apps/web/e2e/intro.spec.ts`), which run in
the six projects of the website (Chromium, Firefox and WebKit, desktop and phone): the intro under
`Skip intro`, the still version with reduced motion, its name whole at 320 × 568 with and without
the WCAG text spacing, Canvas 2D without WebGL (an init script makes every canvas refuse WebGL),
nothing drawn and audio suspended while the tab is hidden, the chunks loaded at idle, and `replay`.

The browser tests run one at a time and take about five minutes in the Playwright image (4.8 min on
2026-12-17, commit 516da18). The screenshot spec rewrites the committed images; review any
difference by eye before committing it. The `Intro engine in Chromium` job of CI runs them in the
Playwright image and keeps the screenshots and measurements it wrote as the `intro-screenshots`
artifact for 14 days. That Chromium antialiases glyph edges slightly differently from a Chromium
installed on the host, so the images of text-heavy moments differ in edge pixels from the committed
ones while showing the same frame.

## Known limits

- The first frames are black until the faces are loaded and the glyphs prepared; with the 4×
  slowdown the preparation takes 0.3 to 0.65 s with WebGL and 0.2 to 0.36 s with Canvas 2D in the
  recorded run, and up to 0.95 s and 0.71 s over seven runs.
- Creating the WebGL engine (the WebGL context, the first run of the code and the plan) is one task
  of 88 to 155 ms with the 4× slowdown in the recorded run (82 to 298 ms over seven runs, and under
  50 ms in some starts), in the task that calls `startIntro`. The website calls it in a task of its
  own, after the frame that answers the click or key press ([On the website](#on-the-website)).
- In WebKit the drawing of a Canvas 2D sprite sheet is not finished within the task that builds it.
  In the WebKit 27.2 of the Playwright image, which has no `scheduler.postTask` and so gets the
  slices as messages, without slowdown, each sheet step takes at most 7 ms, but some steps, at
  varying positions, are followed by a stall of 54 to 234 ms before the next task, so frames are 66
  to 395 ms apart at the longest during the preparation in one series of 20 starts (1.2 s in one of
  them), and 18 to 698 ms apart in other series in the same image. With the sheets built in a single
  task, frames are 414 to 518 ms apart at the longest in the second after `ready` instead (1.1 s in
  one start of 8).
- Once the Canvas 2D sprite sheets are ready, a resize that changes the text sizes or the pixel
  ratio rebuilds all twelve of them in the frame that applies it.
- Canvas 2D draws no aperture grille, RGB fringe or moiré.
- On phones the tunnel stripes show a slight moiré.
- Ticks follow typed bursts (one to four characters revealed together), not single characters.
