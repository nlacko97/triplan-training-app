# Launch on Northflank (free Sandbox)

Status: **live since 10 Dec 2026** at https://http--triplan-app--sr4kffbrzxyd.code.run
(project `triplan`, Frankfurt: service `triplan-app` nf-compute-20, addon `triplan-db`
Postgres 16 nf-compute-20 / 4 GB). Builds from `main` on every push.
Goal: the app reachable from phones, for ~$0, with no code rewrite. The
Cloudflare + Neon design (`production-architecture.md`) stays the long-term plan.

## Why Northflank

Its free Sandbox is the only single platform found that runs an always-on
container *and* a database at $0: "2 services, 2 jobs, and 1 database", "Always on,
no sleeping", "Up to $20/mo of resources", card required (not charged). Always-on
matters: the 10 scheduled jobs (syncs, debriefs, brief, nudges, Sunday re-plan)
run inside the server process (`nuxt.config.ts` → `scheduledTasks`), so a host that
sleeps stops them. The pricing page also says the free tier "should not be used
for production applications": fine for a handful of friends, revisit if it grows.

Not published, to check in the console after sign-up (see the checklist):
service size allowed on Sandbox, the free addon's Postgres size/version, EU region,
request timeout for 30–120 s coach streams (SSE).

## Confirmed through the Northflank MCP (10 Dec, team `triplan-team`, no projects yet)

- Regions include **`europe-west-frankfurt`** (GCP europe-west3), Netherlands, London (`europe-west`), Zurich.
- Plans: nf-compute-10 (0.1 vCPU / 256 MB) $2.70/mo, **nf-compute-20 (0.2 vCPU / 512 MB) $5.40/mo**, nf-compute-50 (0.5 / 1 GB) $12.
- PostgreSQL addon: versions 12–18; storage from **4 GB** (default 6 GB); `importDump`, `externalAccess`, TLS and dump backups supported.
- Estimate: app nf-compute-20 + Postgres nf-compute-10 + 4 GB ≈ $9/mo of resources, inside the Sandbox's "up to $20/mo".
- Not visible through the MCP: which plans the Sandbox allows. Northflank's bundled docs only say "Free projects have separate limits" and "upgrade your plan to scale up your resources".

## Sandbox limits, verified without creating anything (10 Dec)

- **Per-service cap: nf-compute-20 (0.2 vCPU / 512 MB).** A user's dashboard screenshot (github.com/Hennit-Dave/rota/issues/7, 17 Oct 2026) shows bigger plans "Not available due to free project limits".
- **No charges:** pricing page "Sandbox Free · No unexpected charges"; rota #7 "Spending blocked", "You won't be charged while on the Developer Sandbox plan". Card is for verification.
- Always on, one instance per service, no autoscaling; builds default to nf-compute-400-16.
- Still unconfirmed: the database addon's plan/storage cap on free, and whether builds count toward the $20.

### Local test at the free sizes (app 0.2 vCPU / 512 MB, Postgres 256 MB)

| Page (warm) | DB at 0.1 vCPU (nf-compute-10) | DB at 0.2 vCPU (nf-compute-20) | App 0.5 for reference |
|---|---|---|---|
| Home | 2.4 s | 1.4–2.0 s | 0.25 s |
| Plan | 0.6 s | 0.4–0.5 s | 0.04 s |
| Fitness | 9.3 s | 2.5–3.6 s | 1.3 s (DB 0.5) |
| Progress | 5.3 s | 2.5–2.7 s | 1.2 s (DB 0.5) |
| Health / activity / coach | 0.2–0.5 s | 0.3–1.0 s | < 0.1 s |

Memory stayed low (app 120 MB, Postgres 177 MB). So: **Postgres must be nf-compute-20, not -10**; then most pages take under 1 s and Fitness/Progress 2.5–3.5 s. A Mac core is faster than a cloud vCPU, so real numbers may be a little slower. Restoring the dump at 0.1 vCPU took 7.5 min (one-off).

Budget: app nf-compute-20 $5.40 + Postgres nf-compute-20 $5.40 + 4 GB disk ≈ $12/mo of the $20.

## What the app needs (measured 10 Dec, container capped at 512 MB / 0.5 vCPU)

| | Measured | Need from Northflank |
|---|---|---|
| App memory | 43 MB idle; 156–161 MB after loading every heavy page as Laszlo (progress, fitness, records, streams), incl. 4 in parallel | A 512 MB service (nf-compute-20). 256 MB would be tight |
| Page speed at 0.5 vCPU | 15–455 ms per page (cold first hit ≤ 455 ms) | Any shared plan |
| Start-up | Migrations + listening in ~12 s | — |
| Scheduled jobs | Ran on their own in the container: Garmin sync (Laszlo) 5 s, intervals syncs < 1 s, all succeeded; memory peak 128 MB during the window | Always-on service |
| CPU arch | `docker build --platform linux/amd64` works (1 min 42 s on the Mac under emulation) | amd64 |
| Database | 361 MB restored, of which ~295 MB is Garmin FIT files (2,291 files; a third belong to the Garmin-only test user). 66 MB without them. Grows ~5 MB/month | Postgres 16+, 1 GB disk |
| Postgres memory | Restored and served fine inside a 256 MB container | Smallest addon plan |
| Image | ~520 MB, builds in ~1 min (cached) | Build from the Dockerfile, or pull from a registry |

## Files added

- `Dockerfile`: build stage (`nuxt build`), migration-runner deps, slim runtime as
  the `node` user. `npm install` rather than `npm ci`: the lock misses the
  `@emnapi/*` deps of an optional wasm rolldown binding (npm bug), so `npm ci` fails.
- `docker/entrypoint.sh`: runs `docker/migrate.mjs` (Drizzle migrator, pinned to the
  app's drizzle-orm/pg versions), then the server. `SKIP_MIGRATIONS=1` skips it.
- `.dockerignore`.
- `nuxt.config.ts`: `DISABLE_CRON=1` empties `scheduledTasks` (read when
  `nuxt dev`/`nuxt build` starts). Put it in the laptop's `.env` at cutover, or the
  laptop keeps syncing, briefing and pushing alongside production.

## Production environment

| Variable | Value |
|---|---|
| `DATABASE_URL` | Secret group `triplan-db-connection`: the addon's **`POSTGRES_URI_ADMIN`** (internal host). The plain `POSTGRES_URI` user can't `CREATE SCHEMA drizzle`, so migrations fail with it |
| `APP_URL`, `BETTER_AUTH_URL` | `https://<service>.code.run` (or a custom domain later) |
| `BETTER_AUTH_SECRET` | Keep the current one: it also decrypts stored credentials |
| `SIGNUP_ALLOWED_EMAILS` | Left unset on purpose (10 Dec): anyone can sign up. Coach spend is capped by `COACH_MONTHLY_BUDGET_USD` |
| `OPENAI_API_KEY`, `COACH_MONTHLY_BUDGET_USD` | Real key; budget default $3/athlete |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | Same keys; phones re-subscribe on the new address |
| `SMTP_URL`, `RESEND_FROM_EMAIL` | Gmail SMTP with an app password (`smtps://you%40gmail.com:APP_PASSWORD@smtp.gmail.com:465`), from = that Gmail. Never the Mailpit URL. No domain needed |
| `COACH_MCP_TOKENS` | Only if the `/api/mcp` endpoint should be reachable |
| Not needed | `GARMIN_API_KEY` (scripts only), `GOOGLE_*` (Google sign-in is not configured) |

## Where the settings live

- Service env (`triplan-app`): `APP_URL`, `BETTER_AUTH_URL`.
- Secret group `triplan-app-secrets` (made by hand in the UI, all workloads): auth secret,
  OpenAI key, VAPID keys, Gmail SMTP. Source file `tmp/northflank/secrets-to-paste.env`
  (git-ignored).
- Data loaded 10 Dec from a plain gzipped `pg_dump --no-owner --no-privileges` (psql
  `\restrict` lines stripped) through addon → Backups → Import → Restore: 263 MB, 5 min.
  The database stays private (no external access).

## Go / no-go checklist

Before deploying (in the Northflank console, Sandbox project):
- [x] A service can use **512 MB** (nf-compute-20 or bigger).
- [x] The free addon is **PostgreSQL 16+**, with ≥ 1 GB storage.
- [x] An **EU region** (europe-west / Frankfurt / Netherlands) is selectable.
- [x] Data loaded by dashboard upload (no port-forward or public access needed).

After deploying:
- [x] Logs show `[migrate] done` and `Listening`.
- [ ] Login with email + password on the phone; pages load.
- [ ] A coach reply streams to the end (checks the ingress doesn't cut SSE).
- [ ] Settings → Phone notifications: subscribe, then `push-test` from the laptop
      pointed at the prod DB, or wait for the morning brief.
- [ ] A test email arrives (Gmail SMTP).
- [ ] After 30 min: a new `sync_jobs` row per connected athlete.
- [x] Laptop `.env` has `DISABLE_CRON=1`; dev uses its own DB from now on.
- [x] Nightly backup: daily `dump` (zstd) at 02:30 UTC, kept 3 days (short on purpose: unsure whether backup storage counts toward the $20).
