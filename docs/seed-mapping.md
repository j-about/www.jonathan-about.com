# Seed mapping

The first startup of the Directus container imports `apps/directus/seed/content.json` and
`apps/directus/seed/share-image.png` (see [`architecture.md`](./architecture.md#configuration-and-seed)
for when a unit is imported). `content.json` was derived once from the XML export of the previous
website that Jonathan supplied; this document records how each element of that export became a
field. The export itself is not in the repository. `apps/directus/test/unit/seed-content.test.ts`
checks the result against the schema rules, the intro timeline and the ASCII logo bytes.

## `<metadata>`

| Element            | Field                                                                   |
| ------------------ | ----------------------------------------------------------------------- |
| `<title>`          | `site_settings.default_title`; `seo_title` of the `/` page.             |
| `<description>`    | `site_settings.default_description`; `seo_description` of the `/` page. |
| `<author>`         | `site_settings.site_name`.                                              |
| `<twitterCreator>` | `site_settings.x_creator`.                                              |

The other pages are titled `<Page> | Jonathan About` (`Skills`, `Projects`, `Education`,
`Contact`, `Legal`), with a description of at most 160 characters written for each page in the
same style as the home page description.

## Pages

| `route`      | `command_label` | `show_in_menu` | `sort` |
| ------------ | --------------- | -------------- | ------ |
| `/`          | `whoami`        | yes            | 1      |
| `/skills`    | `skills`        | yes            | 2      |
| `/projects`  | `projects`      | yes            | 3      |
| `/education` | `education`     | yes            | 4      |
| `/contact`   | `contact`       | yes            | 5      |
| `/legal`     | `legal`         | no             | 6      |

Project pages (`/projects/<slug>`) come from `projects`, not from `pages`.

## `<header>` and `<connect>`

| Element                           | Field                                                                                      |
| --------------------------------- | ------------------------------------------------------------------------------------------ |
| `<header><name>`                  | `profile.full_name`.                                                                       |
| `<header><title>`                 | `profile.job_title`.                                                                       |
| each `<header><expertise>`        | one `{ label }` of `profile.expertise`, in order.                                          |
| the `tel:` link of `<connect>`    | `profile.phone`, without the `tel:` prefix.                                                |
| the `mailto:` link of `<connect>` | `profile.email`, without the `mailto:` prefix.                                             |
| each `<connect><link>`            | one `contact_links` row: `label` from the attribute, `url` from the text, `sort` in order. |

The `external` attribute is not stored: the website treats a link as external when its URL starts
with `https:`.

## `<bootSequence>`

Each `<message>` becomes one `{ text, char_interval_ms, hold_ms }` of
`intro_settings.boot_messages`, in order. The export's `delay` attribute (50 ms) is replaced by the
interval measured on the reference, 20 ms per character; the hold times are the measured 2400 ms
for the first message and 1500 ms for the others. The other `intro_settings` values are the
measured timings listed in [`content-model.md`](./content-model.md#intro_settings) and
[`measurements.md`](./measurements.md); `title_text`, `traced_number` and `dive_digit_index` stay
empty so that the website derives them from `profile`.

## `<skills>`

Each `<group>` becomes a `skill_groups` row: `category` from the `category` attribute,
`matrix_alias` from the `matrixName` attribute, `sort` in order. Each `<skill>` of the group
becomes a `skills` row of that group, `name` from the text, `sort` in order.

## `<projects>`

| Element         | Field                                                                                                                       |
| --------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `<title>`       | `title`; `seo_title` is `<title> \| Jonathan About`.                                                                        |
| `<description>` | `description`; also `seo_description`.                                                                                      |
| `<website>`     | `website_url`.                                                                                                              |
| `<github>`      | `github_url`.                                                                                                               |
| `<asciiLogo>`   | `ascii_logo`, byte for byte, without the line break that follows the opening tag and the one that precedes the closing tag. |

The slug, `suretbon`, is the project title in lower case without its diacritic (`SûrEtBon`
becomes `suretbon`). The logo has 18 lines of 33 to 35 characters; its SHA-256 is recorded in the
seed test.

## `<education>`

Each `<entry>` becomes an `education` row. `<school>`, `<degree>` and `<fieldOfStudy>` map to
`school`, `degree` and `field_of_study`. The `id` attribute, of the form `oct-2024-nov-2024`, gives
`start_month` and `end_month` in `YYYY-MM` form (`2024-10` and `2024-11`). `sort` follows the order
of the entries, which is most recent first.

## `<legalNotice>`

The legal notice becomes three `legal_sections`, in this order. Bodies are Markdown with `###`
subheadings; e-mail addresses and phone numbers become `mailto:` and `tel:` links.

| `slug`           | `title`        | Body                                                                                                                                                           |
| ---------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `legal-notice`   | Legal notice   | `Website owner` (name, address, email, phone, RCS, SIREN of `<websiteOwner>`) and `Hosting provider` (company, address, phone of `<hostingProvider>`).         |
| `privacy-policy` | Privacy policy | `Data controller`, `Personal data`, `Third-party services`, `Cookies` and `Your rights`, from the elements of `<privacyPolicy>`.                               |
| `terms-of-use`   | Terms of use   | `Purpose`, `Intellectual property`, `Liability` and `Applicable law`, from the elements of `<termsOfUse>`; the repository URL is a link whose text is the URL. |

The texts of `<privacyPolicy>` and `<termsOfUse>` are imported word for word; the
`<intellectualProperty>` clause is the version Jonathan supplied for the public MIT repository. The
seed test checks that the text a reader sees, each link replaced by its text, contains every one of
them.

## Interface strings

The export has no equivalent for the interface strings of `site_settings`; they are written in
English for the terminal:

| Field                    | Seed                           |
| ------------------------ | ------------------------------ |
| `ui_gate_connect`        | `Click to connect`             |
| `ui_skip_intro`          | `Skip intro`                   |
| `ui_skip_link`           | `Skip to content`              |
| `ui_screen_announcement` | `Screen {position} of {count}` |
| `ui_previous`            | `previous`                     |
| `ui_next`                | `next`                         |
| `ui_sound`               | `sound`                        |
| `ui_replay`              | `replay`                       |
| `ui_sound_on`            | `on`                           |
| `ui_sound_off`           | `off`                          |
| `ui_legal`               | `legal`                        |
| `ui_cookie_settings`     | `cookie settings`              |
| `ui_replay_unavailable`  | `the intro is not available`   |
| `ui_ongoing`             | `present`                      |
| `ui_command_placeholder` | `type a command, or help`      |
| `ui_help`                | `help`                         |
| `ui_not_found`           | `command not found`            |
| `ui_suggestions`         | `Did you mean:`                |

`ui_command_help` describes the ten built-in commands:

| `command` | `description`                            |
| --------- | ---------------------------------------- |
| `help`    | list the available commands              |
| `ls`      | list the pages                           |
| `cd`      | open a page, for example cd skills       |
| `cat`     | open a project, for example cat suretbon |
| `whoami`  | open the home page                       |
| `contact` | open the contact page                    |
| `legal`   | open the legal page                      |
| `clear`   | clear the screen                         |
| `replay`  | play the intro again                     |
| `sound`   | turn the sound on or off                 |

`gtm_container_id`, `cookiebot_id` and `csp_extra_origins` are empty: no tag manager, no consent
platform and no extra origin until Jonathan sets them in the Studio.

## Share image

`share-image.png` (1200 × 630) becomes the file `6e35911c-26ca-4c2b-ad06-8437f380cf10`, titled
`Default share image`, and `site_settings.default_share_image`. It is rendered from `profile` by
`tools/share-image` in the terminal face (Courier Prime, from `@jonathan-about/fonts`) and the
terminal colours: the prompt `jonathan@about:~$ whoami` with a block cursor, then the full name, the
job title, the expertise labels joined by `·` and the host `www.jonathan-about.com`, with the
phosphor glow. After a change to the seeded profile:

```bash
pnpm --filter @jonathan-about/share-image render
```

CI runs `pnpm --filter @jonathan-about/share-image check`, which fails when the committed image
differs from its rendering.
