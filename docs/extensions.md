# Studio extensions

Two Directus Studio interfaces, built with `@directus/extensions-sdk` 18.1.2 for Directus 12.7.0,
live in `apps/directus/extensions/`. Code they share is in `packages/studio`
(`@jonathan-about/studio`). Both previews draw in the website's terminal face and colours
(`TERMINAL_COLOURS` and `TERMINAL_FONT_SIZE_PX` from `@jonathan-about/shared/terminal`, the face
from `@jonathan-about/fonts`), and both follow the Studio language: French when the Studio shows
French, English otherwise.

| Extension       | Interface id    | Field                          | Field type                   | Bundle  |
| --------------- | --------------- | ------------------------------ | ---------------------------- | ------- |
| `ascii-art`     | `ascii-art`     | `projects.ascii_logo`          | `text`                       | 30.5 kB |
| `intro-preview` | `intro-preview` | `intro_settings.intro_preview` | alias, no data, presentation | 48.7 kB |

The fields are assigned in the versioned configuration (`apps/directus/sync/`).

## ascii-art

A monospace editor for the ASCII logo of a project, with:

- a native `<textarea>` styled with the Studio's text-area tokens, labelled with the field name;
- the size of the drawing in terminal columns and rows, its line breaks (LF, CR LF, CR or mixed)
  and its tabs. Columns are counted as the website counts them (`lineColumns` from
  `@jonathan-about/shared/terminal`): a tab reaches the next tab stop, every `TAB_SIZE` (8) columns;
- a warning when the drawing is wider than 36 columns, the width of the smallest screen the
  website supports (320 × 568), with the number of lines over the limit;
- a preview at the website's size (16 px Courier Prime, terminal colours, phosphor glow) with a
  dashed line at column 36. Like the website's logo, it draws rows `ASCII_ART_LINE_HEIGHT` (1.15)
  times the font size apart and puts tab stops every `TAB_SIZE` columns. The preview scrolls
  sideways for wide drawings and takes keyboard focus so that it can be scrolled with the arrow
  keys.

The value is kept byte for byte. A textarea only holds LF line breaks, so the editor shows the text
with LF and, when the stored text uses CR LF or CR throughout, writes the edited text back with that
line break. Spaces, tabs and trailing whitespace are stored as typed, and a stored value that is not
edited is never re-emitted. The Studio test checks this on the seeded logo: the API returns the
saved drawing with the same SHA-256 as the typed text.

## intro-preview

A presentation field of the intro settings that replays phases 3 to 5 of the intro from the values
of the form, before they are saved (`inject('values')`):

- **Phase 3**: the title letters appear one by one between the letters-in cues and drop out one by
  one from the letters-out cue to the end of the phase, each in its own shuffled order. The digital
  rain of the website is not drawn.
- **Phase 4**: the block cursor blinks.
- **Phase 5**: each boot message is typed one character per `char_interval_ms`, then held for
  `hold_ms`.

The timeline comes from `introTimingFromContent` and `computeIntroTimeline` of
`@jonathan-about/shared/intro`, the code the website runs; the extension only maps the timeline to
what the screen shows. Empty or invalid fields are listed in a notice, and the message of an
`IntroTimingError` is shown as a validation notice, with Play disabled. An empty Title field stands
for the profile `full_name` in capitals, read with the Studio's API client (`useApi`); when it
cannot be read, a warning says so.

Play, Pause, Resume, Stop and Replay are Studio buttons. A status line announces the phase being
played (`role="status"`), and the screen itself is hidden from assistive technologies. Below the
screen, a table gives the start and duration of each phase and of the whole intro, and a list gives
each boot message with its typing and hold times.

With `prefers-reduced-motion: reduce`, the preview shows the title and every boot message at once,
without animation, and a notice says so. The preference is followed while the page is open.

## Shared code: `packages/studio`

| Export                              | Content                                                                                |
| ----------------------------------- | -------------------------------------------------------------------------------------- |
| `useStudioMessages`                 | Strings of an extension in the Studio language, from the Studio's vue-i18n locale.     |
| `useTerminalFont`                   | Registers the terminal face when a preview mounts (see below).                         |
| `terminalStyle`                     | The terminal look as CSS custom properties for the previews.                           |
| `usePrefersReducedMotion`           | The reduced-motion preference, kept up to date.                                        |
| `fieldLabelOf`                      | The field name from the `fieldData` prop of the Studio form, checked before use.       |
| `@jonathan-about/studio/components` | Typed contracts of `v-button` and `v-notice`, registered in their place in unit tests. |
| `@jonathan-about/studio/testing`    | Test doubles of font loading (`FontFace`, `document.fonts`) and of `matchMedia`.       |
| `@jonathan-about/studio/rollup`     | Rollup plugins for `extension.config.js` (see below).                                  |
| `vue-tsc6` (bin)                    | vue-tsc on TypeScript 6 (see below).                                                   |

Extensions may only rely on the Studio for `@directus/extensions-sdk`, `vue` and `vue-i18n`. The
`studioImportsPlugin` of `@jonathan-about/studio/rollup` fails the build when the bundle imports
any other module, so that a workspace package left unresolved cannot reach the Studio as a bare
import that breaks the extension at run time.

## Terminal face under the Studio CSP

The Studio serves each app extension as one script, and the SDK builds it with Rollup without an
asset plugin. `inlineFontPlugin` (in `@jonathan-about/studio/rollup`) bundles the Courier Prime
WOFF2 file of `@jonathan-about/fonts`, imported with the `?inline` suffix, as a `data:` URL.
`registerTerminalFont` decodes it and adds a `FontFace` built from the bytes to `document.fonts`,
once, reusing the face if the page already has one.

The face needs no `@font-face` rule and no font request, so it does not depend on a source the
Content Security Policy could refuse. Directus 12.7.0 sends `font-src 'self' https: data:`, and
`style-src 'self' https: 'unsafe-inline'`, which also covers the component styles the SDK bundle
injects. The Studio test reads the policy from the response headers and checks, in Chromium, that
the preview is set in `"Courier Prime"` at 16 px, that `document.fonts.check` finds the face and
that its status is `loaded`. Until the face is ready, the previews draw with the fallback faces of
the stack, which have the same advance width. The inlined face (13 216 bytes as WOFF2) accounts for
about 17.6 kB of each bundle.

## Vue and vue-i18n versions

The Studio provides Vue and vue-i18n at run time: Directus 12.7.0 bundles Vue 3.5.43 and vue-i18n
11.4.17. The extensions are type-checked and unit-tested against the versions the workspace
declares, Vue 3.5.47 (the `vue` entry of the pnpm catalog) and vue-i18n 11.4.27, which are later
patch releases of the same minor versions. The extensions use only APIs available in both.

## Type checking: the TypeScript 6 alias

The repository compiles with TypeScript 7.0.2 (`tsc`), which has no programmatic API. vue-tsc needs
one, so `.vue` files are checked with vue-tsc 3.4.1 running TypeScript 6:
`@typescript/typescript6` 6.0.2, published by the TypeScript team, installs TypeScript 6.0.3 under
the npm alias `@typescript/old`, and the `vue-tsc6` command of `packages/studio` hands its `tsc` to
vue-tsc. Each extension has two configurations:

- `tsconfig.json`: the `.ts` sources and tests, checked by `tsc` 7.0.2;
- `tsconfig.vue.json`: the `.vue` components, checked by `vue-tsc6`.

`pnpm run typecheck` in an extension runs both.

## Build and test

```sh
pnpm --filter "./apps/directus/extensions/*" run build      # dist/index.js of each extension
pnpm --filter "./apps/directus/extensions/*" --filter @jonathan-about/studio run typecheck
pnpm --filter "./apps/directus/extensions/*" --filter @jonathan-about/studio run test
```

The unit tests run in Vitest with happy-dom and `@vue/test-utils`. They mount the components with a
vue-i18n instance in the locale under test, the component contracts of
`@jonathan-about/studio/components` and the doubles of `@jonathan-about/studio/testing`; the SDK's
`useApi` is mocked.

The Directus image builds the extensions in its build stage (`apps/directus/Dockerfile`): the
install selects the extensions and their workspace dependencies with the
`{./apps/directus/extensions/*}...` filter, and the image copies each extension's `package.json`
and `dist/` to `/directus/extensions`. Directus logs the loaded extensions at startup.

`apps/directus/test/studio/` holds Playwright tests that run both extensions in the real Studio, in
Chromium, against a Compose stack; its README says how to run them.
