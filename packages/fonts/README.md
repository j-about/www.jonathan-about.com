# @jonathan-about/fonts

Self-hosted, subset WOFF2 fonts of www.jonathan-about.com, with their licences and typed metadata.
The website, the intro engine and the Directus Studio extensions take every face from here; no font
is loaded from a CDN. The choice of each face is recorded in
[`docs/typography.md`](../../docs/typography.md).

| Role     | Family          | File (`files/`)                    | Size (bytes) | Characters                                                                     | Licence    |
| -------- | --------------- | ---------------------------------- | -----------: | ------------------------------------------------------------------------------ | ---------- |
| terminal | `Courier Prime` | `terminal-courier-prime-400.woff2` |       13 216 | 341: Basic Latin, Latin-1, Latin Extended-A, rest of Windows-1252, punctuation | OFL-1.1    |
| rain     | `BIZ UDGothic`  | `rain-biz-udgothic-400.woff2`      |        4 676 | 84: half-width katakana block, digits, `" * + - . : < = > \| ¦`                | OFL-1.1    |
| trace    | `Kosugi Maru`   | `trace-kosugi-maru-400.woff2`      |        1 592 | 12: digits, plus sign, space                                                   | Apache-2.0 |

Each face has one weight (400) and one style (normal). Every character of a subset has the same
advance width, so each subset is monospaced.

## Usage

```ts
// @font-face rules (Vite rewrites the url() references and emits the files).
import '@jonathan-about/fonts/fonts.css';

// Typed metadata: family, fallback stack, font-display, unicode-range, files, metrics, source.
import {
	advanceEm,
	charactersOf,
	normalLineHeightEm,
	rainFont,
	terminalFont,
} from '@jonathan-about/fonts';

element.style.fontFamily = terminalFont.stack; // "Courier Prime", "Courier New", Courier, monospace
advanceEm(terminalFont.metrics); // 0.599609375: one terminal column, equal to 1ch
normalLineHeightEm(terminalFont.metrics); // 1.123046875
```

- **Preload** the terminal file on every page:
  `<link rel="preload" href="…/terminal-courier-prime-400.woff2" as="font" type="font/woff2" crossorigin>`.
  The rain and trace files are needed by the intro only: load their faces before it plays, after the
  page's `load` event, for example with `FontFace.load()` on the faces of `document.fonts`. The
  website does so once its gate is interactive and the page has loaded, or when the intro starts.
- **Canvas and WebGL** do not wait for a face: load it before drawing, for example
  ``await document.fonts.load(`32px ${rainFont.stack}`, charactersOf(rainFont))``.
- **Bold**: there is no bold face. Reset `font-weight` to 400 where user-agent styles set it
  (headings, `strong`, `b`, `th`), or set `font-synthesis-weight: none`, so the browser does not
  embolden the regular face.
- **File URLs**: `FontFile.url` is `new URL('../files/<file>', import.meta.url).href`. Vite rewrites
  this pattern in client builds only. In a Vite SSR build or in Node.js it is a `file:` URL; on the
  server, take the public URL from an explicit Vite asset import instead
  (`import url from '@jonathan-about/fonts/files/terminal-courier-prime-400.woff2?url'`), which
  resolves to the same emitted file as `fonts.css`. The Directus Extensions SDK bundles app
  extensions with Rollup without an asset plugin, so an extension must inline the file (for example
  with an `extension.config.js` Rollup plugin that turns the URL into a `data:` URL).

## Sources

The build reads the complete original TrueType files from the npm packages of the Expo Google Fonts
project, which repackage the files served by Google Fonts. Their outlines and advance widths are
identical, code point by code point, to the files of the
[google/fonts](https://github.com/google/fonts) repository, and their licence files are
byte-identical to that repository's (checked with fontTools, see `docs/typography.md`).

| Family        | Version | npm package (devDependency)              | Upstream                                                                                    | Copyright                              |
| ------------- | ------- | ---------------------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------- |
| Courier Prime | 3.018   | `@expo-google-fonts/courier-prime@0.4.1` | [quoteunquoteapps/CourierPrime](https://github.com/quoteunquoteapps/CourierPrime)           | 2015 The Courier Prime Project Authors |
| BIZ UDGothic  | 1.05    | `@expo-google-fonts/biz-udgothic@0.4.0`  | [googlefonts/morisawa-biz-ud-gothic](https://github.com/googlefonts/morisawa-biz-ud-gothic) | 2022 The BIZ UDGothic Project Authors  |
| Kosugi Maru   | 4.002   | `@expo-google-fonts/kosugi-maru@0.4.1`   | [googlefonts/kosugi-maru](https://github.com/googlefonts/kosugi-maru)                       | 2010 The Kosugi Maru Project Authors   |

BIZ UDGothic is a trademark of Morisawa Inc.

## Licences and modifications

The fonts are not covered by the repository's MIT licence. Each keeps its own licence, committed
next to the files:

- `files/courier-prime-OFL.txt`: SIL Open Font License 1.1 (no Reserved Font Name).
- `files/biz-udgothic-OFL.txt`: SIL Open Font License 1.1 (no Reserved Font Name).
- `files/kosugi-maru-LICENSE.txt`: Apache License 2.0.

The WOFF2 files are modified versions of the original fonts. `scripts/build.ts` changed them as
follows:

- kept only the characters listed in `src/subsets.ts` (and the `.notdef` glyph);
- removed the OpenType layout tables (`GDEF`, `GPOS`, `GSUB`), the TrueType hinting (`fpgm`, `prep`,
  `cvt ` and glyph instructions) and the PostScript glyph names; removed the vertical metrics
  (`vhea`, `vmtx`) of BIZ UDGothic and Kosugi Maru;
- kept, in the `name` table, the copyright, family, subfamily, unique identifier, full name,
  version, PostScript name, trademark, licence and licence URL records (IDs 0 to 7, 13 and 14);
- compressed the result to WOFF2.

## Rebuilding

```sh
pnpm --filter @jonathan-about/fonts build        # writes files/ from the devDependencies
pnpm --filter @jonathan-about/fonts build:check  # fails if a committed file differs from a fresh build
pnpm --filter @jonathan-about/fonts test         # checks the committed files against the metadata
```

`scripts/build.ts` runs on Node.js 26 with type stripping. It subsets with HarfBuzz
(`harfbuzzjs`, WebAssembly) and compresses with Google's WOFF2 encoder (`wawoff2`, WebAssembly), so
it needs no native toolchain; the output is byte-for-byte reproducible. It stops when an original
font lacks a requested character, or when a subset does not map exactly its characters with the
shared advance width, or when its metrics, version or copyright differ from `src/index.ts`. To
change a subset, edit `src/subsets.ts` (and the `unicode-range` in `src/fonts.css`), rebuild, and
commit the files with the change. The generated files are committed so that Docker builds do not
need the subsetting toolchain.
