# Measurements

## Directus startup

Measured on the local stack (`compose.yaml`) on a 4-CPU, 16 GB Linux host, with the image built
from `apps/directus/Dockerfile`. "Ready" is the time from `docker compose up` to the ready marker
(configuration applied and seed done); "healthy" is the time to the first passing health check.
Three runs each.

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
database and the refusal of a destructive change; they run in about two minutes.
