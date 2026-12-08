# Content model

Everything a visitor can read is stored in Directus. This document is the reference for the ten
collections, their fields, their validation and the way the content seed maps onto them. The
versioned schema in `apps/directus/sync/directus/default/schema/` is the source of truth; the
TypeScript types in `packages/shared/src/generated/` are generated from it
(`pnpm --filter @jonathan-about/shared generate`).

Conventions:

- Database identifiers are in English and `snake_case`.
- Every collection uses an auto-incremented integer primary key `id`, hidden in the Studio.
- Every ordered collection has an integer `sort` field, hidden, which the Studio uses for
  drag-and-drop ordering.
- Studio labels, help notes and validation messages are French. Collection names and field names
  are translated through each collection's and field's `translations` (language `fr-FR`); help
  notes and validation messages use `$t:` keys stored in `directus_translations`.
- Lengths are maximum numbers of characters, chosen to fit the terminal layout at the smallest
  supported viewport (320 × 568 CSS px, 36 columns of terminal text).

## Folders

Folders are collections without a table (`schema: null`); the Directus Core tier does not count
them as collections.

| Folder    | Icon       | Collections                                                        |
| --------- | ---------- | ------------------------------------------------------------------ |
| `site`    | `language` | `profile`, `site_settings`, `pages`                                |
| `intro`   | `movie`    | `intro_settings`                                                   |
| `content` | `article`  | `skill_groups`, `skills`, `projects`, `education`, `contact_links` |
| `legal`   | `gavel`    | `legal_sections`                                                   |

## Singletons

### `profile`

| Field       | Type        | Required | Validation                                    | Notes                                  |
| ----------- | ----------- | -------- | --------------------------------------------- | -------------------------------------- |
| `full_name` | string(60)  | yes      |                                               | `Jonathan About`                       |
| `job_title` | string(60)  | yes      |                                               | `Software Engineer`                    |
| `expertise` | json        | yes      | list of `{ label: string(60) }`, at least one | Ordered areas of expertise (repeater). |
| `phone`     | string(16)  | yes      | E.164: `^\+[1-9][0-9]{6,14}$`                 | `+33183644580`                         |
| `email`     | string(254) | yes      | e-mail address                                | `contact@jonathan-about.com`           |

### `site_settings`

| Field                    | Type         | Required | Validation                                     | Notes                                                               |
| ------------------------ | ------------ | -------- | ---------------------------------------------- | ------------------------------------------------------------------- |
| `site_name`              | string(60)   | yes      |                                                | Used in `og:site_name` and JSON-LD `WebSite`.                       |
| `default_title`          | string(70)   | yes      |                                                | Title of pages without their own SEO title.                         |
| `default_description`    | text(160)    | yes      |                                                |                                                                     |
| `default_share_image`    | file (image) | no       | JPEG, PNG or WebP, ≤ 5 MB                      | Served through the `share` preset (1200 × 630).                     |
| `x_creator`              | string(16)   | yes      | `^@[A-Za-z0-9_]{1,15}$`                        | `twitter:creator`.                                                  |
| `gtm_container_id`       | string(16)   | no       | `^GTM-[A-Z0-9]{4,12}$`                         | Empty: no Google Tag Manager.                                       |
| `cookiebot_id`           | string(36)   | no       | UUID                                           | Empty: no Cookiebot.                                                |
| `csp_extra_origins`      | text         | no       | one HTTPS origin per line                      | Added to `connect-src`, `img-src`, `frame-src`.                     |
| `ui_gate_connect`        | string(32)   | yes      |                                                | Gate button label (`Click to connect`).                             |
| `ui_skip_intro`          | string(32)   | yes      |                                                | `Skip intro`                                                        |
| `ui_skip_link`           | string(40)   | yes      |                                                | Skip link (`Skip to content`).                                      |
| `ui_previous`            | string(16)   | yes      |                                                | Status bar, previous screen.                                        |
| `ui_next`                | string(16)   | yes      |                                                | Status bar, next screen.                                            |
| `ui_sound`               | string(16)   | yes      |                                                | Sound toggle label (`sound`).                                       |
| `ui_replay`              | string(16)   | yes      |                                                | `replay`                                                            |
| `ui_legal`               | string(16)   | yes      |                                                | `legal`                                                             |
| `ui_cookie_settings`     | string(24)   | yes      |                                                | `cookie settings`                                                   |
| `ui_command_placeholder` | string(48)   | yes      |                                                | Placeholder of the optional command line.                           |
| `ui_command_help`        | json         | yes      | list of `{ command, description: string(60) }` | Output of `help`; `command` is one of the built-in commands.        |
| `ui_not_found`           | string(60)   | yes      |                                                | Answer to an unknown command and 404 message (`command not found`). |
| `ui_suggestions`         | string(40)   | yes      |                                                | Introduces suggestions (`Did you mean:`).                           |

### `intro_settings`

All durations and offsets are integers in milliseconds. Phase 5 has no stored duration: it lasts as
long as its boot messages (see `packages/shared/src/intro/timeline.ts`).

| Field                            | Seed                                       | Meaning                                                                                          |
| -------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| `phase1_duration_ms`             | 2000                                       | Rain columns start from the top edge until full density.                                         |
| `phase2_duration_ms`             | 4800                                       | Full digital rain.                                                                               |
| `phase3_duration_ms`             | 3800                                       | Trails fade, the name resolves, holds and drops out.                                             |
| `phase3_trail_fade_end_ms`       | 1200                                       | Offset at which the trails have faded out.                                                       |
| `phase3_letters_in_start_ms`     | 400                                        | Offset at which the first letter flickers in.                                                    |
| `phase3_letters_in_end_ms`       | 1600                                       | Offset at which the last letter has flickered in.                                                |
| `phase3_letters_out_start_ms`    | 2800                                       | Offset at which letters start dropping out (they finish at the end of the phase).                |
| `phase4_duration_ms`             | 7050                                       | Black screen with the blinking cursor.                                                           |
| `cursor_blink_half_period_ms`    | 333                                        | On time (equal to off time) of the cursor blink.                                                 |
| `boot_messages`                  | 3 messages                                 | Repeater of `{ text: string(60), char_interval_ms, hold_ms }`.                                   |
| `phase6_duration_ms`             | 24400                                      | Digit grid and traced number.                                                                    |
| `phase6_cut_offsets_ms`          | `[5400, 7900, 10400, 15900, 18400, 19900]` | Offsets of the hard cuts.                                                                        |
| `phase6_first_lock_ms`           | 6900                                       | Offset at which the first digit locks.                                                           |
| `phase6_last_lock_ms`            | 22400                                      | Offset at which the last digit locks.                                                            |
| `phase7_duration_ms`             | 800                                        | Extreme close-up on the dive target.                                                             |
| `phase8_duration_ms`             | 6700                                       | Dive into the target digit.                                                                      |
| `phase8_peak_ms`                 | 2700                                       | Offset of the tunnel brightness peak.                                                            |
| `phase9_duration_ms`             | 1800                                       | Black.                                                                                           |
| `phase10_duration_ms`            | 1200                                       | Point of light, bloom, terminal fade-in.                                                         |
| `phase10_terminal_fade_start_ms` | 500                                        | Offset at which the terminal starts fading in.                                                   |
| `title_text`                     | empty                                      | Name shown in phase 3; empty: profile full name in capitals.                                     |
| `traced_number`                  | empty                                      | Number of phase 6; empty: profile phone in international format.                                 |
| `dive_digit_index`               | empty                                      | Zero-based index of the dive digit among the digits of the traced number; empty: the last digit. |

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
| `show_in_menu`    | boolean            | yes      |                           |                                               |
| `sort`            | integer            |          |                           | Menu order.                                   |
| `seo_title`       | string(70)         | yes      |                           |                                               |
| `seo_description` | text(160)          | yes      |                           |                                               |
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
|                | `group`        | many-to-one `skill_groups` | yes      | Deleting a group deletes its skills.           |
|                | `sort`         | integer                    |          |                                                |

### `projects`

| Field             | Type               | Required | Validation                 | Notes                                                      |
| ----------------- | ------------------ | -------- | -------------------------- | ---------------------------------------------------------- |
| `slug`            | string(64), unique | yes      | `^[a-z0-9]+(-[a-z0-9]+)*$` | URL `/projects/<slug>`.                                    |
| `title`           | string(60)         | yes      |                            |                                                            |
| `description`     | text               | yes      |                            | Markdown (safe subset).                                    |
| `website_url`     | string(2048)       | no       | `^https://`                |                                                            |
| `github_url`      | string(2048)       | no       | `^https://github\.com/`    |                                                            |
| `ascii_logo`      | text               | no       |                            | `ascii-art` interface; whitespace preserved byte for byte. |
| `sort`            | integer            |          |                            |                                                            |
| `seo_title`       | string(70)         | yes      |                            |                                                            |
| `seo_description` | text(160)          | yes      |                            |                                                            |

### `education`

| Field            | Type       | Required | Validation                    | Notes           |
| ---------------- | ---------- | -------- | ----------------------------- | --------------- |
| `school`         | string(60) | yes      |                               |                 |
| `degree`         | string(60) | yes      |                               |                 |
| `field_of_study` | string(60) | yes      |                               |                 |
| `start_month`    | string(7)  | yes      | `^[0-9]{4}-(0[1-9]\|1[0-2])$` | `YYYY-MM`       |
| `end_month`      | string(7)  | no       | same pattern                  | Empty: ongoing. |

The website lists education entries most recent first (by `start_month`, then `end_month`), so this
collection has no manual `sort` field; the Studio list is sorted the same way by default.

### `contact_links`

| Field   | Type         | Required | Validation                                                           | Notes                                  |
| ------- | ------------ | -------- | -------------------------------------------------------------------- | -------------------------------------- |
| `label` | string(30)   | yes      |                                                                      |                                        |
| `url`   | string(2048) | yes      | `^(https://[^\s]+\|tel:\+[1-9][0-9]{6,14}\|mailto:[^\s@]+@[^\s@]+)$` | External when it starts with `https:`. |
| `sort`  | integer      |          |                                                                      |                                        |

### `legal_sections`

| Field   | Type               | Required | Validation                 | Notes                   |
| ------- | ------------------ | -------- | -------------------------- | ----------------------- |
| `slug`  | string(64), unique | yes      | `^[a-z0-9]+(-[a-z0-9]+)*$` | Anchor on `/legal`.     |
| `title` | string(60)         | yes      |                            |                         |
| `body`  | text               | yes      |                            | Markdown (safe subset). |
| `sort`  | integer            |          |                            |                         |

## Files

`directus_files` holds the share images. The website serves a file only when content it serves
references it (`site_settings.default_share_image`, `pages.share_image`), under
`/media/<file id>/<version>`, where `<version>` is derived from the file's `modified_on` (or
`uploaded_on`) timestamp.

Transformation preset: `share`, 1200 × 630, `cover`, JPEG quality 82.

## Seed mapping

See [`seed-mapping.md`](./seed-mapping.md).
