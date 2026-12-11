# Content model

Everything a visitor can read is stored in Directus. This document is the reference for the ten
collections, their fields, their validation and their Studio layout. The versioned schema in
`apps/directus/sync/directus/default/schema/` is the source of truth; the TypeScript types in
`packages/shared/src/generated/content.ts` are generated from it with `pnpm types:generate`, and
`pnpm types:check` fails when they differ.

Conventions:

- Database identifiers are in English and `snake_case`.
- Every collection uses an auto-incremented integer primary key `id`, hidden in the Studio.
- Every list (every collection that is not a singleton) has an integer `sort` field, hidden, which
  the Studio uses for drag-and-drop ordering and the website for the order of the list.
- The Studio is in French. Collection and field names carry English and French `translations`; a
  list collection also names one item in the singular and several in the plural (`Projet`,
  `Projets`), which the Studio uses in its headings and counts; help notes, validation messages and
  the labels of the repeater add buttons are `$t:` keys (`ja_note_<collection>_<field>`,
  `ja_validation_<collection>_<field>`, `ja_add_<collection>_<field>`) stored in English and French
  in `directus_translations`. Notes are plain text: the Studio renders them as Markdown. The flow,
  its operation, the policy and role descriptions and the project descriptor (`Contenu du site`) are
  written in French. The administrator account gets the French interface at its first startup.
- Lengths are maximum numbers of characters, chosen to fit the terminal layout at the smallest
  supported viewport (320 × 568 CSS px), which has room for 36 columns of 14 px terminal text on the
  gate and on a page split into screens, where no scroll bar takes from its width
  (`SMALLEST_VIEWPORT_COLUMNS` of `@jonathan-about/shared/terminal`), and for 34 beside a classic
  scroll bar of 15 px, where the page scrolls as a document. Button labels, which the website keeps
  on one line, fit in them with what it draws around them: 24 columns at most in the menu
  (`command_label` in brackets), 30 in the status bar (the sound toggle: `ui_sound`, `: ` and
  `ui_sound_on` or `ui_sound_off`, in brackets), 32 for `ui_skip_intro` and 36 on the gate's connect
  row, which holds the block cursor and the gap after it (`GATE_CURSOR_COLUMNS`, 2 columns) before
  `ui_gate_connect` in brackets: its validation keeps it to 30 characters
  (`GATE_CONNECT_MAX_LENGTH`). `apps/directus/test/unit/terminal-lengths.test.ts` checks these sums
  against the schema. Under WCAG text spacing, a label wider than its row wraps inside its button.
  The completions of the command line wrap like other texts (`cd projects/<slug>`). The command
  field's placeholder is set in a 16 px font on one line: its validation keeps it to 24 characters,
  which fit that width with WCAG text spacing.
- Validation patterns are checked by the Studio when an item is saved; the content seed is checked
  against the same rules by `apps/directus/test/unit/seed-content.test.ts`.

## Folders

Folders are collections without a table (`schema: null`); the Directus Core tier does not count
them as collections. The collections are listed in this order in the Studio navigation.

| Folder    | Icon       | Collections                                                        |
| --------- | ---------- | ------------------------------------------------------------------ |
| `site`    | `language` | `profile`, `site_settings`, `pages`                                |
| `intro`   | `movie`    | `intro_settings`                                                   |
| `content` | `article`  | `skill_groups`, `skills`, `projects`, `education`, `contact_links` |
| `legal`   | `gavel`    | `legal_sections`                                                   |

## Singletons

### `profile`

| Field       | Type        | Required | Validation                                    | Notes                                                         |
| ----------- | ----------- | -------- | --------------------------------------------- | ------------------------------------------------------------- |
| `full_name` | string(60)  | yes      |                                               | `Jonathan About`; the intro title when `title_text` is empty. |
| `job_title` | string(60)  | yes      |                                               | `Software Engineer`                                           |
| `expertise` | json        | yes      | list of `{ label: string(60) }`, at least one | Ordered areas of expertise (repeater).                        |
| `phone`     | string(16)  | yes      | E.164: `^\+[1-9][0-9]{6,14}$`                 | `+33183644580`                                                |
| `email`     | string(254) | yes      | `^[^\s@]+@[^\s@]+\.[^\s@]+$`                  | `contact@jonathan-about.com`                                  |

### `site_settings`

The form is divided into four groups (presentation fields without data): `group_seo`,
`group_interface`, `group_tracking` and `group_security`.

| Group     | Field                    | Type         | Required | Validation                                     | Notes                                                               |
| --------- | ------------------------ | ------------ | -------- | ---------------------------------------------- | ------------------------------------------------------------------- |
| SEO       | `site_name`              | string(60)   | yes      |                                                | Used in `og:site_name` and JSON-LD `WebSite`.                       |
| SEO       | `default_title`          | string(70)   | yes      |                                                | Title of pages without their own SEO title.                         |
| SEO       | `default_description`    | string(160)  | yes      |                                                | Multi-line input.                                                   |
| SEO       | `default_share_image`    | file (image) | no       | JPEG, PNG or WebP, ≤ 5 MB                      | Served through the `share` preset (1200 × 630).                     |
| SEO       | `x_creator`              | string(16)   | yes      | `^@[A-Za-z0-9_]{1,15}$`                        | `twitter:creator`.                                                  |
| Interface | `ui_gate_connect`        | string(32)   | yes      | at most 30 characters                          | Gate button label (`Click to connect`).                             |
| Interface | `ui_skip_intro`          | string(32)   | yes      |                                                | `Skip intro`                                                        |
| Interface | `ui_skip_link`           | string(40)   | yes      |                                                | Skip link (`Skip to content`).                                      |
| Interface | `ui_screen_announcement` | string(60)   | yes      | contains `{position}` and `{count}`            | Announced on a screen change (`Screen {position} of {count}`).      |
| Interface | `ui_previous`            | string(16)   | yes      |                                                | Status bar, previous screen.                                        |
| Interface | `ui_next`                | string(16)   | yes      |                                                | Status bar, next screen.                                            |
| Interface | `ui_sound`               | string(16)   | yes      |                                                | Sound toggle label (`sound`).                                       |
| Interface | `ui_replay`              | string(16)   | yes      |                                                | `replay`                                                            |
| Interface | `ui_sound_on`            | string(8)    | yes      |                                                | Sound state shown while sound is on (`on`).                         |
| Interface | `ui_sound_off`           | string(8)    | yes      |                                                | Sound state shown while sound is off (`off`).                       |
| Interface | `ui_legal`               | string(16)   | yes      |                                                | `legal`                                                             |
| Interface | `ui_cookie_settings`     | string(24)   | yes      |                                                | `cookie settings`                                                   |
| Interface | `ui_replay_unavailable`  | string(60)   | yes      |                                                | `replay` without an intro to play (`the intro is not available`).   |
| Interface | `ui_ongoing`             | string(16)   | yes      |                                                | End of an ongoing education entry (`present`).                      |
| Interface | `ui_command_placeholder` | string(48)   | yes      | at most 24 characters                          | Placeholder and name of the command field.                          |
| Interface | `ui_help`                | string(16)   | yes      |                                                | Button after the command field that runs `help` (`help`).           |
| Interface | `ui_command_help`        | json         | yes      | list of `{ command, description: string(60) }` | Output of `help`; `command` is one of the built-in commands.        |
| Interface | `ui_not_found`           | string(60)   | yes      |                                                | Answer to an unknown command and 404 message (`command not found`). |
| Interface | `ui_suggestions`         | string(40)   | yes      |                                                | Introduces suggestions (`Did you mean:`).                           |
| Tracking  | `gtm_container_id`       | string(16)   | no       | `^GTM-[A-Z0-9]{4,12}$`                         | Empty: no Google Tag Manager.                                       |
| Tracking  | `cookiebot_id`           | string(36)   | no       | UUID                                           | Empty: no Cookiebot.                                                |
| Security  | `csp_extra_origins`      | text         | no       | one HTTPS origin per line                      | Added to `connect-src`, `img-src`, `frame-src`.                     |

The built-in commands offered by `ui_command_help.command` are `help`, `ls`, `cd`, `cat`,
`whoami`, `contact`, `legal`, `clear`, `replay` and `sound`.

`ui_screen_announcement`, `ui_sound_on`, `ui_sound_off`, `ui_replay_unavailable`, `ui_ongoing` and
`ui_help` have a database default equal to their seed value: the seed is imported once per
database, so a database seeded before these fields existed gets their value when the configuration
adds them.

### `intro_settings`

All durations and offsets are integers in milliseconds, between 0 and 120 000 unless stated
otherwise. Phase 5 has no stored duration: it lasts as long as its boot messages (see
`packages/shared/src/intro/timeline.ts`). The form is divided into six groups, in the order of the
intro, and starts with `intro_preview`, a presentation field of the `intro-preview` interface that
replays the title and the boot messages from the unsaved form values.

| Group                          | Field                            | Seed                                       | Meaning                                                                                          |
| ------------------------------ | -------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| Texts (`group_texts`)          | `title_text`                     | empty                                      | string(40), 17 characters at most. Phase 3 name, one line; empty: profile full name in capitals. |
| Texts                          | `traced_number`                  | empty                                      | string(24), `^\+?[0-9]+( [0-9]+)*$`. Number of phase 6; empty: profile phone.                    |
| Texts                          | `dive_digit_index`               | empty                                      | 0–30. Zero-based index of the dive digit among the digits of the traced number; empty: the last. |
| Rain (`group_rain`)            | `phase1_duration_ms`             | 2000                                       | Rain columns start from the top edge until full density.                                         |
| Rain                           | `phase2_duration_ms`             | 4800                                       | Full digital rain.                                                                               |
| Name (`group_name`)            | `phase3_duration_ms`             | 3800                                       | Trails fade, the name resolves, holds and drops out.                                             |
| Name                           | `phase3_trail_fade_end_ms`       | 1200                                       | Offset at which the trails have faded out.                                                       |
| Name                           | `phase3_letters_in_start_ms`     | 400                                        | Offset at which the first letter flickers in.                                                    |
| Name                           | `phase3_letters_in_end_ms`       | 1600                                       | Offset at which the last letter has flickered in.                                                |
| Name                           | `phase3_letters_out_start_ms`    | 2800                                       | Offset at which letters start dropping out (they finish at the end of the phase).                |
| Cursor and boot (`group_boot`) | `phase4_duration_ms`             | 7050                                       | Black screen with the blinking cursor.                                                           |
| Cursor and boot                | `cursor_blink_half_period_ms`    | 333                                        | 10–5000. On time (equal to off time) of the cursor blink.                                        |
| Cursor and boot                | `boot_messages`                  | 3 messages                                 | Repeater of `{ text: string(60), char_interval_ms: 0–1000, hold_ms: 0–60000 }`, at least one.    |
| Trace (`group_trace`)          | `phase6_duration_ms`             | 24400                                      | Digit grid and traced number.                                                                    |
| Trace                          | `phase6_cuts`                    | `[5400, 7900, 10400, 15900, 18400, 19900]` | Repeater of `{ offset_ms }`: the hard cuts to closer framings, in increasing order.              |
| Trace                          | `phase6_first_lock_ms`           | 6900                                       | Offset at which the first digit locks.                                                           |
| Trace                          | `phase6_last_lock_ms`            | 22400                                      | Offset at which the last digit locks.                                                            |
| Trace                          | `phase7_duration_ms`             | 800                                        | Extreme close-up on the dive target.                                                             |
| Dive (`group_dive`)            | `phase8_duration_ms`             | 6700                                       | Dive into the target digit.                                                                      |
| Dive                           | `phase8_peak_ms`                 | 2700                                       | Offset of the tunnel brightness peak.                                                            |
| Dive                           | `phase9_duration_ms`             | 1800                                       | Black.                                                                                           |
| Dive                           | `phase10_duration_ms`            | 1200                                       | Point of light, bloom, terminal fade-in.                                                         |
| Dive                           | `phase10_terminal_fade_start_ms` | 500                                        | Offset at which the terminal starts fading in.                                                   |

The intro sets its title on one line ([intro](./intro.md#device-adaptation)), so the length of
`title_text` follows that layout at 320 × 568. The line takes at most 90 % of the width, 288 px, and
a title of n characters makes at most 2n − 1 cells, as a space between words becomes three empty
cells. With letters of 14 px, the smallest terminal text (`NARROW_FONT_SIZE_PX` of
`@jonathan-about/shared/terminal`), a cell is 8.39 px wide and 34 cells fit: 17 characters make 33
cells, 18 make 35. The validation of `title_text` (`^.{0,17}$`, or empty) keeps the title to
`INTRO_TITLE_MAX_CHARACTERS` (17) of `@jonathan-about/shared/intro`, spaces included; the column
stays string(40), as shrinking it is a destructive schema change
([architecture](./architecture.md#destructive-schema-changes)).
`packages/intro/test/title-limit.test.ts` reads the validation from the versioned schema and checks
with `computeLayout` that the longest title it accepts keeps its letters at 14 px or more at
320 × 568, and that one more character takes them below.

An empty `title_text` stands for `profile.full_name` in capitals, which keeps its 60 characters: the
full name is also the heading of the home page and the `name` of the JSON-LD `Person`, where a
longer name belongs, and `title_text` exists to give the intro a shorter form. Field validation
cannot compare two collections, so the Studio warns instead: the note of `full_name` says that a
name of more than 17 characters needs a shorter `title_text`, and the `intro-preview` of the intro
settings shows a warning with the number of characters and how to shorten the title whenever the
title it previews, typed or taken from the profile, is longer than 17 characters.

The Studio refuses to save a field outside its range, with the field's validation message. The
durations and offsets have validation rules. Directus field validation cannot reach the items of a
list, so the `intro-validation` hook ([extensions](./extensions.md#intro-validation)) checks the two
repeaters when the item is saved: at least one boot message, each within the bounds above, and cut
offsets in increasing order; it refuses the save and names the field and the faulty item.

Each offset must also lie within its phase, the phase 3 cues must be in the order of the table and
the first lock must not follow the last one. These rules across fields are not checked on save:
`computeIntroTimeline` checks them, and the `intro-preview` interface runs it on the form values,
says in the Studio language which rule is broken and how to fix the values, and disables Play. The
website runs it on the stored values; when they break a rule, it logs `Intro settings unusable, the
intro is skipped` and serves every page without the intro (the gate leads straight to the page)
until the settings are corrected.

Seeded boot messages (character interval measured on the reference, about 20 ms):

| Text                                                  | `char_interval_ms` | `hold_ms` |
| ----------------------------------------------------- | ------------------ | --------- |
| `Call trans opt: received. 2-19-98 13:24:18 REC:Log>` | 20                 | 2400      |
| `Trace program: running`                              | 20                 | 1500      |
| `The Matrix has you...`                               | 20                 | 1500      |

With these values phase 5 lasts 7280 ms, phase 6 starts at 24 930 ms and the intro lasts
59 830 ms.

## Collections

### `pages`

| Field             | Type               | Required | Validation                | Notes                                         |
| ----------------- | ------------------ | -------- | ------------------------- | --------------------------------------------- |
| `route`           | string(64), unique | yes      | `^/([a-z0-9-]+)?$`        | `/`, `/skills`, …                             |
| `command_label`   | string(20)         | yes      | `^[a-z0-9-]+$`            | Menu button (`[ skills ]`) and typed command. |
| `show_in_menu`    | boolean            | no       |                           | Default `true`; `false` for `/legal`.         |
| `sort`            | integer            |          |                           | Menu order.                                   |
| `seo_title`       | string(70)         | yes      |                           |                                               |
| `seo_description` | string(160)        | yes      |                           | Multi-line input.                             |
| `share_image`     | file (image)       | no       | JPEG, PNG or WebP, ≤ 5 MB | Overrides the default share image.            |

Display template: `{{command_label}} — {{route}}`.

### `skill_groups` and `skills`

| Collection     | Field          | Type                       | Required | Notes                                          |
| -------------- | -------------- | -------------------------- | -------- | ---------------------------------------------- |
| `skill_groups` | `category`     | string(40)                 | yes      | Real category name, shown first.               |
|                | `matrix_alias` | string(30)                 | yes      | Secondary tag.                                 |
|                | `sort`         | integer                    |          |                                                |
|                | `skills`       | one-to-many alias          |          | Skills of the group, ordered by `skills.sort`. |
| `skills`       | `name`         | string(40)                 | yes      |                                                |
|                | `skill_group`  | many-to-one `skill_groups` | yes      | Deleting a group deletes its skills.           |
|                | `sort`         | integer                    |          |                                                |

Display templates: `{{category}} ({{matrix_alias}})` and `{{name}}`. Removing a skill from a group
in the group form deletes the skill.

### `projects`

| Field             | Type               | Required | Validation                     | Notes                                                      |
| ----------------- | ------------------ | -------- | ------------------------------ | ---------------------------------------------------------- |
| `slug`            | string(64), unique | yes      | `^[a-z0-9]+(-[a-z0-9]+)*$`     | URL `/projects/<slug>`.                                    |
| `title`           | string(60)         | yes      |                                |                                                            |
| `description`     | text               | yes      |                                | Markdown (safe subset).                                    |
| `website_url`     | string(2048)       | no       | `^https://[^\s]+$`             |                                                            |
| `github_url`      | string(2048)       | no       | `^https://github\.com/[^\s]+$` |                                                            |
| `ascii_logo`      | text               | no       |                                | `ascii-art` interface; whitespace preserved byte for byte. |
| `sort`            | integer            |          |                                |                                                            |
| `seo_title`       | string(70)         | yes      |                                |                                                            |
| `seo_description` | string(160)        | yes      |                                | Multi-line input.                                          |

### `education`

| Field            | Type       | Required | Validation                    | Notes           |
| ---------------- | ---------- | -------- | ----------------------------- | --------------- |
| `school`         | string(60) | yes      |                               |                 |
| `degree`         | string(60) | yes      |                               |                 |
| `field_of_study` | string(60) | yes      |                               |                 |
| `start_month`    | string(7)  | yes      | `^[0-9]{4}-(0[1-9]\|1[0-2])$` | `YYYY-MM`       |
| `end_month`      | string(7)  | no       | same pattern                  | Empty: ongoing. |
| `sort`           | integer    |          |                               |                 |

The website lists education entries in the order of the Studio list, by `sort`, like the other
lists; the seed orders them most recent first. An entry created without a `sort` value, as the
Studio creates it, takes the place of its dates: the `education-order` hook puts it before the
first entry of the list that it is more recent than (a later start month, or the same start month
and a later end month, an ongoing entry ending last), or last when there is none, and renumbers the
list from 1 ([extensions](./extensions.md#education-order)). Changing the months of an entry
afterwards does not move it; dragging it does. A shared Studio preset shows the school, degree,
field of study and months in columns, sorted by `sort` so that the rows can be dragged. Display
template: `{{school}} — {{field_of_study}} ({{start_month}})`.

### `contact_links`

| Field   | Type         | Required | Validation                                                                    | Notes                                  |
| ------- | ------------ | -------- | ----------------------------------------------------------------------------- | -------------------------------------- |
| `label` | string(30)   | yes      |                                                                               |                                        |
| `url`   | string(2048) | yes      | `^(https://[^\s]+\|tel:\+[1-9][0-9]{6,14}\|mailto:[^\s@]+@[^\s@]+\.[^\s@]+)$` | External when it starts with `https:`. |
| `sort`  | integer      |          |                                                                               |                                        |

### `legal_sections`

| Field   | Type               | Required | Validation                 | Notes                   |
| ------- | ------------------ | -------- | -------------------------- | ----------------------- |
| `slug`  | string(64), unique | yes      | `^[a-z0-9]+(-[a-z0-9]+)*$` | Anchor on `/legal`.     |
| `title` | string(60)         | yes      |                            |                         |
| `body`  | text               | yes      |                            | Markdown (safe subset). |
| `sort`  | integer            |          |                            |                         |

## Files

`directus_files` holds the share images. Uploads are limited to JPEG, PNG and WebP of at most
5 MB (`FILES_MIME_TYPE_ALLOW_LIST`, `FILES_MAX_UPLOAD_SIZE`). Deleting a file clears the fields
that reference it. The website serves a file only when content it serves references it
(`site_settings.default_share_image`, `pages.share_image`), under `/media/<file id>/<version>`,
where `<version>` is derived from the file's `modified_on` (or `uploaded_on`) timestamp.

Transformation preset: `share`, 1200 × 630, `cover`, JPEG quality 82. Directus only accepts
transformations through presets (`storage_asset_transform: presets`).

## Access

| Policy               | Attached to                 | Studio | Permissions                                                  |
| -------------------- | --------------------------- | ------ | ------------------------------------------------------------ |
| `Administrator`      | role `Administrator`        | yes    | Administrator access.                                        |
| `Site reader`        | role `Site reader`          | no     | Read on the ten content collections and on `directus_files`. |
| `Configuration sync` | the startup service account | no     | Administrator access, only while a container starts.         |
| Public               | anonymous requests          | no     | None.                                                        |

The `site-reader` user belongs to the `Site reader` role and authenticates with the static token
of `SITE_READER_TOKEN`. See [`architecture.md`](./architecture.md#configuration-and-seed) for the
service account and the Studio seat budget.

Role and policy names are in English, because Environment Sync identifies roles and policies by
name and Directus creates the `Administrator` role and policy under that name; their descriptions
are in French.

## Flow

The cache invalidation flow, `Invalider le cache du site` in the Studio, runs after every create,
update and delete in the content collections, after every reordering of a list and after every file
upload. A drag and drop in a Studio list is saved through `POST /utils/sort/<collection>`, which
Directus emits as `items.sort`, not as an update; Directus does not limit that event to the
collections the flow lists, so the flow runs on the reordering of any list. Its single operation,
`Appeler le site`, sends `POST {{$env.REVALIDATE_URL}}` with the event and collection as JSON and
the header `Authorization: Bearer {{$env.REVALIDATE_TOKEN}}`; both variables are exposed to flows
through `FLOWS_ENV_ALLOW_LIST`.

## Seed mapping

See [`seed-mapping.md`](./seed-mapping.md).
