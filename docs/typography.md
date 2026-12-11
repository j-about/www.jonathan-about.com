# Typography

The site uses three monospace faces, one per role. All three are openly licensed, self-hosted,
subset to the characters each role draws, and shipped by `packages/fonts`
([`@jonathan-about/fonts`](../packages/fonts/README.md)). No text on the site is set in anything
but a monospace face.

| Role     | Face                     | Licence    | File                               | Size (bytes) | `font-display` |
| -------- | ------------------------ | ---------- | ---------------------------------- | -----------: | -------------- |
| terminal | Courier Prime 3.018, 400 | OFL-1.1    | `terminal-courier-prime-400.woff2` |       13 216 | `swap`         |
| rain     | BIZ UDGothic 1.05, 400   | OFL-1.1    | `rain-biz-udgothic-400.woff2`      |        4 676 | `block`        |
| trace    | Kosugi Maru 4.002, 400   | Apache-2.0 | `trace-kosugi-maru-400.woff2`      |        1 592 | `block`        |

## Requirements

From the specification:

- Terminal text, boot messages and the name: a monospace typewriter face with bracketed slab serifs
  and a double-storey `a`, medium weight (Courier-like). The name is set in capitals with wide
  tracking.
- Rain: a monospace face that covers half-width katakana, rendered mirrored.
- Trace digits: a rounded monospace sans-serif.
- Only fonts whose licence allows web embedding and redistribution in a public MIT-licensed
  repository. Fonts are self-hosted, subset and preloaded, and their licence files are committed.
  Fan-made "Matrix" fonts are excluded, because their licences do not clearly allow redistribution.
- Content pages reach LCP under 2.0 s on a mid-range phone over 4G, so the terminal face must stay
  small.

## Method

1. **Candidates** were taken from npm. For each family, the licence was read from the package's own
   licence file (`LICENSE` of `@fontsource/*`, `LICENSE_FONT` of `@expo-google-fonts/*`), including
   the Reserved Font Name clause of the OFL header.
2. **Coverage and metrics** were read from the complete TrueType files with fontTools 4.69.1:
   character map per block, advance width of every glyph (monospace check), `hhea` and `OS/2`
   vertical metrics, stem width of `I` at half the cap height, and `fsType` (0, installable
   embedding, for the three retained fonts).
3. **Specimens** of every candidate were rendered in headless Chromium (Playwright 1.65.2,
   `deviceScaleFactor: 1`) on black with green text: large `aRg 0 Ix`, the name in capitals with
   `letter-spacing: 0.5em`, a boot message, punctuation; the katakana block upright and mirrored;
   the traced number `+33 1 83 64 45 80` and digit columns. Close-ups at 150 px compared serifs,
   `a`, stroke terminals and stroke contrast.
4. **The subsets** were then built, rendered again through `fonts.css` and measured in Chromium.

### Source packages

`@fontsource/*` packages hold WOFF2 files already sliced by the Google Fonts `unicode-range` slices:
Latin text is split into `latin` and `latin-ext`, characters outside the slices (arrows, box drawing)
are dropped, and the 63 half-width katakana of a Japanese family are spread over 29 numbered slices.
They are not a suitable input for subsetting. The `@expo-google-fonts/*` packages hold the complete
TrueType files served by Google Fonts. For the three retained families, fontTools showed that the
outline and advance width of every code point are identical to the files of the
[google/fonts](https://github.com/google/fonts) repository; the files differ only in packaging
(no `DSIG`, another glyph order, recomputed `head` and `hhea` fields, a rebuilt `GSUB`). Their
`LICENSE_FONT` files are byte-identical to that repository's licence files. The build reads them
as exact-version devDependencies.

## Terminal

| Candidate       | npm package                          | Licence (checked file) | Coverage                                                                  | Design (stem of `I`, advance)                                                                                 | WOFF2 of the terminal characters | Verdict                                                              |
| --------------- | ------------------------------------ | ---------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------: | -------------------------------------------------------------------- |
| Courier Prime   | `@expo-google-fonts/courier-prime`   | OFL-1.1, no RFN        | Latin-1 full, Latin Ext-A 125/128, punctuation; no arrows, no box drawing | Courier skeleton with even, monoline strokes; bracketed slab serifs; double-storey `a` (73/1000 em, 0.600 em) |                         13 216 B | **Chosen**                                                           |
| Cutive Mono     | `@expo-google-fonts/cutive-mono`     | OFL-1.1, no RFN        | Latin-1 95/96, Latin Ext-A 125/128                                        | Typewriter face with slab serifs and double-storey `a`, but a thin stroke (47/1000 em, 0.605 em)              |                         14 320 B | Runner-up: too light for the medium weight asked                     |
| Libertinus Mono | `@expo-google-fonts/libertinus-mono` | OFL-1.1, no RFN        | Latin Ext-A full, arrows, 40 box-drawing characters                       | Slab serifs and double-storey `a`, but marked thick-thin contrast and wide proportions (93/1000 em, 0.640 em) |                         17 804 B | Rejected: less Courier-like, 35 % larger, 6 % fewer columns per line |
| Xanh Mono       | `@expo-google-fonts/xanh-mono`       | OFL-1.1, no RFN        | Latin Ext-A 103/128                                                       | Narrow, high-contrast display serif (0.500 em)                                                                |                                  | Rejected: not Courier-like                                           |
| Special Elite   | `@expo-google-fonts/special-elite`   | Apache-2.0             | Latin Ext-A 127/128                                                       | Distressed typewriter texture; ASCII advance widths from 402 to 1429 units per 2048                           |                                  | Rejected: not monospace                                              |
| Noto Sans Mono  | `@expo-google-fonts/noto-sans-mono`  | OFL-1.1, no RFN        | Full Latin, arrows, box drawing, block elements                           | Sans-serif                                                                                                    |                                  | Rejected: no slab serifs                                             |

Nimbus Mono PS, TeX Gyre Cursor, Courier 10 Pitch: no maintained npm package of the original files
was found (only third-party repackages of unclear provenance), so they were not shortlisted.

Decisions:

- **Courier Prime Regular, no bold.** Courier Prime's regular weight already has the medium colour
  asked for (a stem of 73/1000 em, against 47/1000 em for Cutive Mono). The terminal design marks
  headings with capitals, colour and spacing, not weight, and the bold face would add 13 728 bytes
  to the critical path. The site must not let the browser synthesise a bold (see the package
  README).
- **One file, Latin Extended-A included.** Splitting Latin Extended-A into a second
  `unicode-range` file would save 2.5 kB on the preloaded file (10 736 bytes, against 13 216),
  at the cost of a second request and a late swap for names with Central European letters.
- **No hinting.** Only Windows applies TrueType hinting; keeping it would make the file 70 % larger
  (22 540 bytes, against 13 216) on every device, including the phones of the performance budget.
- **Characters** (341): Basic Latin, Latin-1 Supplement, Latin Extended-A except U+0138, U+0149 and
  U+017F (absent from the font), the rest of Windows-1252 (`ƒ ˆ ˜`), the general punctuation of
  English and French text (`‑ – — ‘ ’ ‚ “ ” „ † ‡ • … ‰ ′ ″ ‹ › ⁄`), `€`, `™` and `−`. `SûrEtBon`
  is covered. Courier Prime has no arrows (`← → ↑ ↓`), box drawing or block elements; such
  characters, if content uses them, are drawn by the next family of the stack.
- **Fallback stack** `"Courier Prime", "Courier New", Courier, monospace` with `font-display: swap`:
  text paints at once in Courier New (Windows, macOS and iOS ship it; Linux distributions alias it
  to the metric-compatible Liberation Mono), whose advance width, 1229/2048 em, matches Courier
  Prime's 1228/2048 em, so the swap does not reflow lines. Systems without Courier New (Android)
  fall back to their generic monospace.

### Terminal metrics

| Metric (font units, 2048 per em) | Value | In em        |
| -------------------------------- | ----: | ------------ |
| Advance width of every glyph     |  1228 | 0.599609375  |
| Ascender (`hhea` = `OS/2` typo)  |  1600 | 0.78125      |
| Descender                        |  -700 | -0.341796875 |
| Line gap                         |     0 | 0            |
| `line-height: normal`            |  2300 | 1.123046875  |
| Cap height                       |  1187 | 0.579589844  |
| x-height                         |   924 | 0.451171875  |

`USE_TYPO_METRICS` is set and the typographic metrics equal the `hhea` metrics, so every platform
computes the same normal line height. One terminal column is exactly `1ch`.

Measured in Chromium through `fonts.css` (`deviceScaleFactor: 1`): the advance is
`font-size × 0.599609375` exactly (9.59375 px at 16 px; `1ch` gives the same value), and the
`line-height: normal` line box is 13, 14, 16, 17, 18, 20, 23 and 27 px at 12, 13, 14, 15, 16, 18,
20 and 24 px (the ascent and descent are rounded separately). A 36-column line is 21.59 em wide:
345 px at 16 px, 302 px at 14 px.

The text is 16 px (`TERMINAL_FONT_SIZE_PX`), and 14 px (`NARROW_FONT_SIZE_PX`) in windows at most
26rem wide, where the gutters are 8 px (`NARROW_GUTTER_PX`). On the smallest supported viewport, 320
px wide, a page split into screens neither scrolls nor shows a scroll bar in its output area, so its
text has 304 px on every platform: 36 columns (`SMALLEST_VIEWPORT_COLUMNS`, from
`@jonathan-about/shared/terminal`), counted at 0.6 em a column (`COLUMN_WIDTH_EM`, the advance
rounded up, with which the style sheet sizes ASCII logos). An ASCII logo of 36 columns is drawn at
14 px there, and a wider one smaller (`apps/web/e2e/screens.spec.ts`). The Studio warns about a logo
wider than these 36 columns ([`extensions.md`](./extensions.md#ascii-art)).

A page that scrolls as a document (without JavaScript, when the website's script cannot start, or
when splitting stops) has the window's scroll bar. An overlay scroll bar, which phones draw, takes
no width; a classic one, which some desktop platforms draw beside the page, takes its width from the
text: 15 px in Chromium on Linux, which leaves 289 px on a 320 px viewport, 34 columns of 14 px. A
logo of 35 or 36 columns is drawn smaller there, about 13.8 px and 13.4 px, the whole drawing within
the output (`apps/web/e2e/reflow.spec.ts`); where user styles make the drawing wider than its size
allows and nothing corrects it, its box scrolls it and takes keyboard focus
(`apps/web/e2e/start.spec.ts`).

## Rain

| Candidate         | npm package                            | Licence (checked file) | Half-width katakana U+FF61–FF9F | Monospace for the rain characters          | Design                                                                | Verdict                                     |
| ----------------- | -------------------------------------- | ---------------------- | ------------------------------- | ------------------------------------------ | --------------------------------------------------------------------- | ------------------------------------------- |
| BIZ UDGothic      | `@expo-google-fonts/biz-udgothic`      | OFL-1.1, no RFN        | 63/63                           | Yes (1024/2048 em), all 11 symbols present | Clean gothic with even strokes and open forms, crisp when drawn small | **Chosen**                                  |
| Kosugi            | `@expo-google-fonts/kosugi`            | Apache-2.0             | 63/63                           | Yes (512/1024 em), `¦` missing             | Gothic with slightly flared stroke ends                               | Runner-up: lacks `¦`                        |
| DotGothic16       | `@expo-google-fonts/dotgothic16`       | OFL-1.1, no RFN        | 63/63                           | Yes (500/1000 em)                          | Pixel (bitmap-style) design                                           | Rejected: pixel design, not the reference's |
| Kosugi Maru       | `@expo-google-fonts/kosugi-maru`       | Apache-2.0             | 63/63                           | Yes (512/1024 em), `¦` missing             | Rounded terminals                                                     | Rejected for the rain (used for the trace)  |
| M PLUS Rounded 1c | `@expo-google-fonts/m-plus-rounded-1c` | OFL-1.1, no RFN        | 63/63                           | No: Latin symbols are proportional         | Rounded                                                               | Rejected                                    |
| Zen Maru Gothic   | `@expo-google-fonts/zen-maru-gothic`   | OFL-1.1, no RFN        | 63/63                           | No: proportional digits and symbols        | Rounded                                                               | Rejected                                    |
| M PLUS 1 Code     | `@expo-google-fonts/m-plus-1-code`     | OFL-1.1, no RFN        | 0/63 in the Google Fonts build  | n/a                                        | Specimen showed system fallback glyphs for the katakana               | Rejected: no half-width katakana            |

Noto Sans Mono CJK and Source Han Mono have no maintained npm package of the original files.

The rain subset holds the half-width katakana block (U+FF61–FF9F: the 55 katakana, the long vowel
mark, the two sound marks and five half-width punctuation marks), the digits and
`" * + - . : < = > | ¦`: 84 characters, nothing else. The intro engine draws the glyphs mirrored
(`scale(-1, 1)` on the canvas, or `transform: scaleX(-1)` in CSS); the font is not mirrored.

## Trace digits

| Candidate         | npm package                            | Licence (checked file)                                    | Digits, `+`, space                              | Design                                      | Verdict                                                          |
| ----------------- | -------------------------------------- | --------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------- | ---------------------------------------------------------------- |
| Kosugi Maru       | `@expo-google-fonts/kosugi-maru`       | Apache-2.0                                                | One advance (512/1024 em) for all twelve        | Rounded sans-serif, fully rounded terminals | **Chosen**                                                       |
| M PLUS Rounded 1c | `@expo-google-fonts/m-plus-rounded-1c` | OFL-1.1, no RFN                                           | Tabular digits (620), but `+` 734 and space 270 | Rounded sans-serif, wider                   | Runner-up: not monospace for `+` and space                       |
| Varela Round      | `@expo-google-fonts/varela-round`      | OFL-1.1 with Reserved Font Names "Varela", "Varela Round" | Tabular digits (628), `+` 562, space 260        | Rounded geometric sans-serif                | Rejected: not monospace; a subset may not keep the reserved name |
| Sono              | `@expo-google-fonts/sono`              | OFL-1.1, no RFN                                           | Monospace (1238/2000 em)                        | Soft but not rounded terminals              | Rejected: not rounded                                            |
| Zen Maru Gothic   | `@expo-google-fonts/zen-maru-gothic`   | OFL-1.1, no RFN                                           | Proportional digits                             | Rounded, light                              | Rejected: not monospace                                          |

The trace subset holds the digits, the plus sign and the space (12 characters): every traced
number is an international phone number such as `+33 1 83 64 45 80`.

## Loading

- `font-display: block` for the rain and the trace: their glyphs are short-lived intro graphics, and
  drawing them in a fallback design, then swapping, would show a different typeface mid-animation.
  The files are small (4.7 kB and 1.6 kB). Canvas and WebGL drawing never wait for a face, so the
  intro engine must load both faces (`document.fonts.load`) before its first frame.
- Every document preloads the terminal file (`app/root.tsx`). The intro host
  (`app/lib/intro-host.ts`) loads the rain and trace faces ahead of the intro, with
  `FontFace.load()` on the faces of the page's `@font-face` rules: once the gate is interactive and
  the page has loaded, when the browser is idle, so that they have arrived when the visitor
  connects, or when the intro starts if that comes first, as with `replay` on a content page. The
  engine's `document.fonts.load` then finds them loaded. The HTML does not preload them, and the
  idle callback waits for the page's `load` event: until then, WebKit holds the first paint of the
  gate while a font it fetches is pending.
- See the [package README](../packages/fonts/README.md) for the server-side URL of the files (Vite
  SSR) and for the Directus Studio extensions, whose Rollup build does not emit assets.

## Licences

Courier Prime and BIZ UDGothic are under the SIL Open Font License 1.1 without a Reserved Font
Name, so the subsets keep their family names. Kosugi Maru is under the Apache License 2.0. The
licence of each font is committed next to its file in `packages/fonts/files/`, the copyright and
licence records stay in each file's `name` table, and the package README lists the modifications
the subsetting made. BIZ UDGothic is a trademark of Morisawa Inc.; the name only identifies the
font.
