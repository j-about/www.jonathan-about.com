# Studio browser tests

Playwright tests of the `ascii-art`, `intro-preview`, `intro-validation` and `education-order`
extensions in the real Directus Studio, in Chromium. They sign in as the administrator, edit the
seeded content, save through the Studio and check what the API stored, then put the seeded values
back; the `intro-validation` test checks that a refused save leaves the stored value unchanged, the
test of the intro title checks that the Studio refuses a title of 18 characters with its French
validation message, while the preview warns about it, and saves one of 17, and the
`education-order` test creates an entry, checks that it heads the list, then deletes it and puts
the sort values back.

Run them against a Compose stack started from an image built with the current extensions, with an
empty database (the tests expect the seeded content):

```sh
STUDIO_URL=http://localhost:8055 ADMIN_EMAIL=… ADMIN_PASSWORD=… \
  pnpm --filter @jonathan-about/directus run test:studio
```

| Variable                   | Meaning                                                                  |
| -------------------------- | ------------------------------------------------------------------------ |
| `STUDIO_URL`               | URL of Directus, `http://localhost:8055` by default.                     |
| `ADMIN_EMAIL`              | Administrator e-mail address, as in the stack's environment file.        |
| `ADMIN_PASSWORD`           | Administrator password, as in the stack's environment file.              |
| `CHROMIUM_EXECUTABLE_PATH` | Optional Chromium binary, instead of the one installed with Playwright.  |
| `STUDIO_SCREENSHOT_DIR`    | Optional folder for the screenshots (1440 × 900) and the facts measured. |

The tests run one at a time, as they change the language of the administrator account and the seeded
items, and put both back. CI runs them in the `stack-browsers` job of
[`.github/workflows/ci.yml`](../../../../.github/workflows/ci.yml), against the stack started from
the images it built, before the website's browser tests, and keeps their screenshots as an artefact.
