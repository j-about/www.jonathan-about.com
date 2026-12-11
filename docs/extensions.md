# Directus extensions

Two Studio interfaces and two API hooks, built with `@directus/extensions-sdk` 18.1.2 for Directus
12.7.0, live in `apps/directus/extensions/`. Code the interfaces share is in `packages/studio`
(`@jonathan-about/studio`). Both previews draw in the website's terminal face and colours
(`TERMINAL_COLOURS` and `TERMINAL_FONT_SIZE_PX` from `@jonathan-about/shared/terminal`, the face
from `@jonathan-about/fonts`), and both follow the Studio language: French when the Studio shows
French, English otherwise.

| Extension       | Interface id    | Field                          | Field type                   | Bundle  |
| --------------- | --------------- | ------------------------------ | ---------------------------- | ------- |
| `ascii-art`     | `ascii-art`     | `projects.ascii_logo`          | `text`                       | 31.4 kB |
| `intro-preview` | `intro-preview` | `intro_settings.intro_preview` | alias, no data, presentation | 53.7 kB |

The fields are assigned in the versioned configuration (`apps/directus/sync/`). The hooks run on
saves: `intro-validation` (2.6 kB bundle) checks the repeaters of `intro_settings`, and
`education-order` (1.7 kB bundle) places a new education entry at its dates.

## ascii-art

A monospace editor for the ASCII logo of a project, with:

- a native `<textarea>` styled with the Studio's text-area tokens, labelled with the field name;
- the size of the drawing in terminal columns and rows, its line breaks (LF, CR LF, CR or mixed)
  and its tabs;
- a warning when the drawing is wider than 36 columns (`SMALLEST_VIEWPORT_COLUMNS` from
  `@jonathan-about/shared/terminal`), the width of the smallest screen the website supports (320 ×
  568) in its layout split into screens: its 304 px between the 8 px gutters hold 36 columns of 14
  px text, and neither the page nor the output area shows a scroll bar that would take from them.
  The website draws a wider logo smaller there. Where the page scrolls as a document (without
  JavaScript, when the website's script cannot start, or when splitting stops), a classic scroll
  bar, which some desktop platforms draw beside the page, leaves 289 px, 34 columns, and the website
  draws a logo of 35 or 36 columns smaller too ([`typography.md`](./typography.md)). The warning
  gives the numbers of the lines over the limit;
- a preview at the website's size (16 px Courier Prime, terminal colours, phosphor glow) with a
  dashed line at column 36. Like the website's logo, it draws rows `ASCII_ART_LINE_HEIGHT` (1.15)
  times the font size apart and puts tab stops every `TAB_SIZE` columns. The preview scrolls
  sideways for wide drawings and takes keyboard focus so that it can be scrolled with the arrow
  keys.

The size, the warning and the preview describe the drawing as the website draws it, with
`drawnArt` from `@jonathan-about/shared/terminal`, the function the website's `AsciiLogo` uses: the
text is split at every line break, the whitespace at the end of each line (spaces, tabs and the
other characters JavaScript's `trimEnd` removes) is left out, and so are the lines left blank at the
start and the end; blank lines between drawn lines stay. Columns are counted on the lines drawn as
the website counts them (`artColumns` and `lineColumns`): one per code point, a tab up to the next
tab stop, every `TAB_SIZE` (8) columns. Rows are the lines drawn, and the tabs counted are those
drawn. When the text holds what is not drawn, the size line says so: `2 lignes vides au début ou à
la fin, non dessinées` (a line break at the very end of the text does not start another line) and
`blancs en fin de ligne, non dessinés`. The seeded logo measures 34 columns × 18 rows: three of its
lines are 35 characters long only because they end with a space. The warning numbers the lines over
the limit as the editor does, from the first line of the text, blank lines at the start included.
An empty or blank text shows no drawing, as on the website.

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
what the screen shows. Empty or invalid fields are listed in a notice, and an `IntroTimingError` is
shown as a validation notice, with Play disabled. The notice words the error's `problem` (a value
that is not a whole number of milliseconds, an offset after the end of its phase, or two values in
the wrong order) in the Studio language, with the labels of the form fields, and says how to fix
the values, for example "Première lettre à (3 000 ms) vient après Dernière lettre à (1 600 ms) :
diminuez la première valeur ou augmentez la seconde." An empty Title field stands for the profile
`full_name` in capitals, read with the Studio's API client (`useApi`); when it cannot be read, a
warning says so. When the previewed title, typed or taken from the profile, has more than 17
characters (`INTRO_TITLE_MAX_CHARACTERS` of `@jonathan-about/shared/intro`), a warning gives its
number of characters, explains that the intro sets it on one line, where its letters would be
smaller than 14 px on a phone 320 px wide, and says how to fix it: shorten the Title field, or fill
it with a title of 17 characters at most when the profile name stands for it. The Studio refuses to
save a longer Title ([content model](./content-model.md#intro_settings)).

Play, Pause, Resume, Stop and Replay are Studio buttons. A status line announces the phase being
played (`role="status"`), and the screen itself is hidden from assistive technologies. Below the
screen, a table gives the start and duration of each phase and of the whole intro, and a list gives
each boot message with its typing and hold times.

With `prefers-reduced-motion: reduce`, the preview shows the title and every boot message at once,
without animation, and a notice says so. The preference is followed while the page is open.

## intro-validation

An API hook on the filter events `intro_settings.items.create` and `intro_settings.items.update`,
which Directus emits before it stores an item. Directus field validation applies a filter to the
submitted value and cannot reach the items of a JSON list, so the hook checks the two repeaters of
the intro settings with the rules of `@jonathan-about/shared/intro` (`bootMessagesProblems` and
`phase6CutsProblems`). The numbers are whole milliseconds.

| Field           | Rule                                                                                                              |
| --------------- | ----------------------------------------------------------------------------------------------------------------- |
| `boot_messages` | At least one message; `text` of 1 to 60 characters; `char_interval_ms` from 0 to 1000; `hold_ms` from 0 to 60000. |
| `phase6_cuts`   | `offset_ms` from 0 to 120000, never before the previous cut.                                                      |

A repeater the payload leaves out keeps its stored value and is not checked. For each repeater that
breaks a rule, the hook throws a Directus `FAILED_VALIDATION` error (status 400) naming the field,
the position of the first faulty value (`path`, for example `[1, "hold_ms"]`), the Directus
validation type and the bound, and Directus refuses the whole save. The Studio lists the field with
its validation message (`ja_validation_intro_settings_boot_messages` or
`ja_validation_intro_settings_phase6_cuts`, in French in the French Studio) above the form and keeps
the edits unsaved. The Studio inputs carry the same bounds (minimum, maximum, maximum length); a
unit test of `apps/directus` checks that they match the rules. Rules across fields, such as a cut
within phase 6, are left to `computeIntroTimeline` (see [content
model](./content-model.md#intro_settings)).

The bundle imports nothing: `defineHook` of the SDK only types the hook, and the error is built in
the form Directus gives its own errors (name `DirectusError`, `code`, `status`, `extensions`).

## education-order

An API hook on the filter event `education.items.create`, which Directus emits inside the
transaction of the save, before it stores the item. The website lists education entries in the
order of the Studio list (`sort`), and Directus stores no `sort` value for an item created in the
Studio, which would list a new entry last. When the payload has no `sort` value, the hook reads the
list in its order (by `sort`, entries without one last, then by ID), puts the new entry before the
first entry it is more recent than, or last when there is none, and renumbers the list from 1
around it through the transaction's Knex connection, as Directus does when a row is dragged
(`POST /utils/sort/<collection>`). An entry is more recent than another when it starts in a later
month, or in the same month and ends later; an ongoing entry ends last, and an entry without a valid
start month is more recent than none. In a list ordered most recent first, the new entry lands at
its date.

An entry created with a `sort` value, as the seed creates them, keeps it. Updates are not handled:
changing the months of an entry does not move it, and dragging it moves it like any other row. If
the save fails, for example on a field that breaks its validation, the transaction is rolled back
with the new sort values.

The bundle imports nothing: the type of the Knex connection comes from the types of the SDK.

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

Interfaces may only rely on the Studio for `@directus/extensions-sdk`, `vue` and `vue-i18n`. The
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
vue-tsc. Each interface has two configurations:

- `tsconfig.json`: the `.ts` sources and tests, checked by `tsc` 7.0.2, which sees each `.vue`
  file through `types/vue-shim.d.ts` as a component of unknown props;
- `tsconfig.vue.json`: the `.vue` components together with the same `.ts` sources and tests,
  checked by `vue-tsc6` on TypeScript 6.0.3, so that the tests that mount a component are checked
  against its real props. The `.ts` files are thus checked by both compilers.

`pnpm run typecheck` in an interface runs both. The hooks have no `.vue` file and only
`tsconfig.json`.

## Build and test

```sh
pnpm --filter "./apps/directus/extensions/*" run build      # dist/index.js of each extension
pnpm --filter "./apps/directus/extensions/*" --filter @jonathan-about/studio run typecheck
pnpm --filter "./apps/directus/extensions/*" --filter @jonathan-about/studio run test
```

The unit tests of the interfaces run in Vitest with happy-dom and `@vue/test-utils`. They mount the
components with a vue-i18n instance in the locale under test, the component contracts of
`@jonathan-about/studio/components` and the doubles of `@jonathan-about/studio/testing`; the SDK's
`useApi` is mocked. The unit tests of the hooks run in Node.js: they call the check or the placement
with payloads and an in-memory list, and register each hook with a recording `filter`. The Docker
integration test of `apps/directus` checks that the API refuses a boot message out of range and
places new education entries at their dates.

The Directus image builds the extensions in its build stage (`apps/directus/Dockerfile`): the
install selects the extensions and their workspace dependencies with the
`{./apps/directus/extensions/*}...` filter, and the image copies each extension's `package.json`
and `dist/` to `/directus/extensions`. Directus logs the loaded extensions at startup.

`apps/directus/test/studio/` holds Playwright tests that run the four extensions in the real
Studio, in Chromium, against a Compose stack; its README says how to run them.
