# Production architecture: serverless on Cloudflare + Neon

Status: design, 10 Nov 2026 (v2). Nothing built yet. Replaces the v1 of the same
day (one 2 GB VPS) and the Oct 22 idea (FIT files on the droplet disk).

**In one line:** the Nuxt app runs as a Cloudflare Worker, Postgres is Neon
(serverless, scale-to-zero), activity streams are small blobs in R2, and all
background work is one cron tick feeding a Cloudflare Queue. No server, no OS, no
disk to fill. **About $5 a month** for 5–25 athletes. Going to a few hundred is a
plan upgrade, not a redesign.

```mermaid
flowchart LR
  phone[Phone / browser<br/>PWA + web push] -->|HTTPS| edge
  subgraph CF[Cloudflare]
    edge[Worker: Nuxt SSR + API<br/>Smart Placement → Frankfurt]
    assets[(Static assets<br/>free, cached at edge)]
    cron[[Cron tick<br/>every 15 min]] --> sched[Scheduler DO<br/>who is due? no DB wake]
    sched --> q[(Queue: jobs<br/>retries + dead-letter)]
    edge -->|enqueue| q
    q --> consumer[Queue consumer<br/>sync · debrief · brief · nudges · re-plan]
    coach[Durable Object per coach thread<br/>resumable SSE]
    edge <--> coach
    hd[Hyperdrive<br/>pooling]
    r2[(R2<br/>streams · FIT cache 14 d · backups)]
  end
  edge --> hd
  consumer --> hd
  coach --> hd
  hd --> neon[(Neon Postgres<br/>Frankfurt, scale-to-zero)]
  edge --> r2
  consumer --> r2
  consumer --> ext[intervals.icu · Garmin · OpenAI<br/>Resend · Open-Meteo · Web Push]
  coach --> ext
  garmin[Garmin push webhook] -.-> edge
  gh[GitHub Actions] -->|migrate, deploy, nightly pg_dump| neon
  gh -->|wrangler deploy| edge
```

## 1. What the app actually needs (measured 10 Nov)

| Need | Fact | What it means for hosting |
|---|---|---|
| Users | 7 accounts; 5–6 real athletes now, a couple of dozen expected | Tiny. Any platform's smallest tier fits on traffic |
| State | One Postgres DB: 365 MB, of which `garmin_fit_files` is **303 MB**. The rest is 52 MB (13 MB `garmin_daily`, 13 MB workouts, 10 MB Garmin summaries, 6 MB `sync_jobs` log) | Storage is only big because of raw FIT files |
| Streams | A FIT file is ~240 KB. Our compact encoding of what we read from it is **~9 KB** (28× smaller, measured on 120 activities) | Drop FIT, keep compact streams → ~4–5 MB Postgres + ~3.6 MB streams per Garmin athlete-year |
| Work type | Almost all I/O wait: OpenAI streaming (coach turns of 30–90 s), Sunday re-plan (~100 s). Syncs are short: Garmin incremental **1.9 s median / 3.2 s p90**, intervals **0.2 s median** (last 30 days of `sync_jobs`; the earlier "65 s" was an average inflated by backfills) | **Pay for CPU, not wall time.** This one fact rules out most "free" serverless tiers |
| CPU peaks | FIT parse 0.1–0.3 s; SSR tens of ms; scrypt login ~50 ms | Fine anywhere except a 10 ms CPU cap |
| Memory | Node process 164 MB idle, ~200 MB after SSR; biggest FIT +45 MB | A V8 isolate needs much less than a Node process, but 128 MB per isolate is a limit to test (§8) |
| Schedules | 10 cron entries (every 15/30 min, hourly, nightly, Sunday) | Collapse into one tick + queue |
| Long jobs | Garmin first sync up to 18 min; history import in 40 MB batches | Must be resumable chunks, not one request |
| Realtime | SSE coach stream; web push; morning brief at a chosen local hour | Needs streaming responses and reliable cron |
| Build | `.output/server` 28 MB (16 MB node_modules), `.output/public` 8 MB | Under the Worker's 64 MiB limit |

Code facts that make a move cheap: every DB access goes through one function
(`useDb()` in `server/db/client.ts`); every stream read goes through
`garmin/activityStreams.ts`; module-level `Map`s are only caches; sessions already
live in Postgres (better-auth). The only filesystem readers are dev tools (admin
analyses, `learn/disk.ts`).

## 2. Options compared

| | A. **Cloudflare Workers + Neon + R2** | B. Cloud Run + Neon + R2 | C. One VPS (Hetzner / DO) | D. Oracle Always Free VM | E. PaaS free tiers (Render, Koyeb, Railway) |
|---|---|---|---|---|---|
| $/month at 6 athletes | **$5** | $0 | €6.49 Hetzner CAX11 (if orderable) / $12–14 DO 2 GB | $0 | $0 |
| at ~25 athletes | **$5** (Neon may move to ~$5–10, §5) | ~$5–15 (wall-clock billing) | same | $0 | not viable |
| Billing model fit | **CPU-time only**: waiting on OpenAI/Garmin is free | Bills wall time of every open request: 30–90 s coach streams eat the 50 h free CPU allowance | Flat | Flat | Sleep after idle |
| Cold start | ~none (isolates) | 2–4 s after idle (container + Neon wake) | none | none | 30 s+ wake |
| Ops burden | **None**: no OS, no Postgres to run | None | OS patches, Postgres, backups, disk | Same as C, plus capacity and account risk | Low |
| Code changes | Moderate (§7): Workers runtime port | Small: same Node build in a container | None | None | None |
| Scales to hundreds | Config only | Config only | Bigger box, then split | No | No |
| Risks | Runtime compatibility (spike in §8) | Cost creep, cold starts | You are the SRE | **Oracle halved A1 to 2 OCPU/12 GB in 2026 and disabled over-limit instances**; idle reclamation. Not for health data | Expiring free DBs, 512 MB RAM |

**Pick A.** It's the only option with no server to run, no cold starts, and a bill
that doesn't grow with how long OpenAI or Garmin take to answer. It costs $5
because the Workers free plan caps CPU at 10 ms per request, which SSR and FIT
parsing exceed. Nothing $0 is reliable enough for athletes' health data.
**B is the fallback** if the spike (§8) fails: the storage and jobs design below is
the same, so a miss costs only the Workers-specific glue.

## 3. The architecture

### 3.1 Request path
- **Worker** built with Nitro's `cloudflare_module` preset: SSR pages + all 184 API
  routes. **Smart Placement** runs it next to Neon in Frankfurt, so the DB is ~1 ms
  away. Bucharest users reach a local Cloudflare edge first.
- **Static assets** (`.output/public`, fonts, the service worker) are Workers
  Static Assets: free and cached at the edge.
- **Hyperdrive** pools Postgres connections, so a request doesn't pay a TCP+TLS
  handshake to Neon.
- **Public Learn pages** (`/api/learn`, articles) get `Cache-Control` and the edge
  cache; they're the same for everyone.
- **Auth:** better-auth as today, with its cookie cache on, so most requests don't
  read the session row.

### 3.2 Data: three places, nothing else

| Store | Holds | Size |
|---|---|---|
| **Neon Postgres** (Frankfurt, `aws-eu-central-1`) | Everything relational: users, plans, normalized activities + `raw`, wellness, Garmin summaries/daily, notes, coach threads, notifications, friends | ~40 MB today without FIT; ~4–5 MB per athlete-year |
| **R2 bucket `triplan-streams`** | One compact stream per Garmin activity (`streams/{userId}/{garminActivityId}.v{n}.br`, ~9 KB; multisport stored per leg, already sliced). A `fit-cache/` prefix keeps raw FIT for 14 days, **deleted by an R2 lifecycle rule** (no cleanup code) | ~3.6 MB per Garmin athlete-year |
| **R2 bucket `triplan-backups`** | Nightly encrypted `pg_dump`; lifecycle deletes after **30 days** (`/privacy` promises deleted accounts leave backups within 30 days) | ~10–30 MB per dump |

- **Streams go in R2, not Postgres** (a change from v1). They are write-once blobs
  read one at a time by key. R2 is $0.015/GB after 10 GB free with no egress fees;
  Neon storage is $0.35/GB. Keeping them out of Postgres also keeps the DB under
  Neon's free 1 GB for a couple of dozen athletes and keeps dumps small.
- **intervals.icu athletes store no streams**: fetched on demand, as today.
- **Codec** (`shared/streams/compact.ts`, pure, as designed in v1): quantize →
  delta → zigzag varint → brotli (`node:zlib` works in Workers). It decodes to the
  same `FitStreams` shape, so readers don't change. Parity tests: load within 0.5,
  bests within 1 W / 1 s, on all ~750 of Laszlo's activities.
- **Pruning** (nightly job): `sync_jobs` > 30 days, `notification_log` > 90 days,
  `rate_limit_events` > 7 days.
- Optional lever later: `default_toast_compression = lz4` for `raw`/`payload` JSON.
  Not needed at this size.

### 3.3 Background work: one tick, one queue

- **One Cron Trigger every 15 min** replaces the ten `scheduledTasks` entries
  (Nitro turns `scheduledTasks` into Cron Triggers on this preset). The tick only
  decides what is due and **enqueues** it: intervals sync every 30 min, Garmin
  every 2 h until webhooks, brief/nudges per athlete when `briefDue` / quiet hours
  allow, Sunday re-plan in each athlete's local window, nightly jobs once a day.
  The timing rules stay where they are today; they move from "do it" to "enqueue it".
- **The tick must not wake Postgres** (this decides whether Neon stays free, §5). A
  **`Scheduler` Durable Object** (its own SQLite storage, included in Workers Paid)
  holds what the tick needs per athlete: timezone, brief hour, connected sources,
  last-sync cursors, next-due times. The tick asks the DO, which costs no Neon time,
  and enqueues only what is due. The sync job asks intervals.icu / Garmin "anything
  newer than the cursor?" first and opens a DB connection only if the answer is yes.
  Nightly jobs (thresholds, pruning, durability) share one 04:00 window. Settings
  changes update the DO.
- **Cloudflare Queue `jobs`**: one message per (kind, athlete). The consumer runs
  the existing handlers (`syncGarminUser`, `processQueuedDebriefs`,
  `runScheduledSundayReplans` per user, …). It gets 15 min wall time per batch,
  retries with backoff, and sends failures after 5 attempts to a **dead-letter
  queue**, which pushes an alert to the admin. One athlete's slow sync no longer
  delays anyone's brief.
- Every handler is **idempotent per (kind, user, day/window)**, using the dedupe
  keys we already have (`notification_log`, `morning-brief:YYYY-MM-DD`, pending
  draft check). A retried or duplicated message is harmless.
- **Long jobs are chunked:** a Garmin first sync or history import becomes one
  message per 28/90-day chunk (the chunk sizes already exist in `garmin/sync.ts`),
  each re-enqueueing the next. (Cloudflare Workflows would also fit; the queue is
  enough and simpler.)
- **Fire-and-forget calls become messages:** `void processGarminImport(...)` in
  `import/garmin/finish.post.ts` and `void rebuild(...)` in `records/build.ts`
  (a Worker stops when the response is sent, apart from a 30 s `waitUntil`).
- **On-demand jobs** (Sync now, import finished, debrief after a webhook) go
  straight to the queue from the request, so they start within seconds.

### 3.4 The coach: a Durable Object per thread

A Worker request stops when the client disconnects. Today a coach turn keeps
running in Node after the phone locks; on Workers it would be killed. So each
thread gets a **Durable Object** (`CoachThread`): the API route forwards the turn to
it, the DO runs the `agent.ts` loop (OpenAI calls, tool rounds, `turn.ts` save) and
streams events. Clients that drop and reconnect re-attach and get the rest of the
stream.

This also gives us something we don't have today: **resumable coach replies**.
Close the app mid-answer, reopen, and the reply is still streaming or finished. A
"reply ready" push becomes trivial (handover idea #8).

### 3.5 Garmin: Personal key for Laszlo, Starter for everyone else
- **Laszlo's own account:** Personal API key, polled every 2 h as a queue job (a
  sync is ~2 s). Allowed: his own data, in a tool he runs for himself.
- **Every other athlete:** not on a Personal key (see §3.6). Until Starter is
  approved, they link Garmin → intervals.icu (free) and connect intervals to
  TriPlan, which already works end to end.
- **Starter tier** (free, push only, no history): Garmin calls
  `POST /api/garmin/webhook` → verify → enqueue `garmin:activity` / `garmin:daily` →
  fetch that one FIT → parse → compact stream to R2, FIT to `fit-cache/` → load,
  bests, durability, projection. Users connect through Garmin's OAuth. History comes
  from the export import (already built). Cost grows with activities, not
  athletes × polls.

### 3.5.1 Webhooks instead of polling (Garmin Starter, intervals.icu)

Webhooks are the event-driven column of §5.1, so they help Neon rather than hurt
it, with three rules:

1. **The webhook endpoint never touches Postgres.** It verifies the call (Garmin's
   signature, intervals.icu's shared secret in the payload), hands the event to the
   athlete's `Scheduler` DO and returns 200.
2. **The DO coalesces.** A finished activity is flushed at once (sync → debrief →
   feel prompt). Wellness summaries (Garmin dailies, sleep, HRV; intervals
   `WELLNESS_UPDATED`) keep the latest per type and day and flush at most hourly,
   plus right before the athlete's brief window. Garmin re-sends a day's summary
   every time the watch syncs (how often isn't documented), and without
   coalescing each re-send would wake Neon for 5+ minutes. Subscribe only to what
   we read: activities + files, dailies, sleep, HRV, body composition. No epochs
   and no stress details.
3. **Keep a safety net.** Webhooks get lost: one Garmin developer reported only 0.3%
   of dailies pings arriving for a while, and intervals' `WELLNESS_UPDATED` has open
   forum reports. One change-detected catch-up sync per athlete in the 04:00 window
   costs one DB wake a day. Upserts are already idempotent (external ids), so a
   duplicate event is harmless.

intervals.icu webhooks only exist for **OAuth apps**. Today each athlete pastes an
API key, so adopting them means registering a TriPlan OAuth app (its management
page has the webhook switch) and asking athletes to reconnect once. Until then,
intervals stays on the change-detected poll, which also costs no DB time when
nothing changed. `ACTIVITY_ANALYZED` arrives about 60 s after upload (intervals
merges events first). Strava-sourced activities send no webhooks.

### 3.6 Garmin terms: what they say and what we must do

Read on 11 Nov 2026: *Garmin Connect Developer Program Agreement*, FRM-0952 Rev. B
(PDF dated March 2026, the en-US link Garmin and every write-up cite). Not legal
advice.

**AI is allowed, with conditions (§15.10).** If End User Data is processed by AI,
the privacy policy must carry a conspicuous **AI transparency statement** that
(a) explains the nature and purpose of the AI processing and (b) includes
**explicit consent from each user before any AI processing**, easy withdrawal at
any time, and updates when laws or Garmin policy change. Garmin can ask for proof
(§15.7). Nothing in the agreement bans AI coaching, and training isn't banned
either (we don't train anyway).

The scary quote ("create or maintain any AI model, AI system or AI generated
knowledge base using Garmin Device Sourced Data") is from a **reader comment** on
DC Rainmaker (#61) with no source, and **it's not in this agreement**. It might be
in the portal's click-through for Starter, so read that before clicking accept. If
it's there, the coach notebook and stored debriefs could count as an "AI-generated
knowledge base", and we'd need Garmin's written OK.

**The real problem is the Personal key, not AI.** The Personal tier is "one person
using their own data" and is not meant for apps serving other people. The agreement
also forbids sharing the License Key or giving others access to the API without
written permission (§5.2(e), (o)), and running "an alternative authorization system
that is not specifically approved by Garmin" (§15.8). Having friends paste their
Personal keys into TriPlan is exactly that. It's fine for Laszlo, not for anyone else.

Other clauses that apply to us:

| Clause | Says | We do |
|---|---|---|
| §4.1 | License is non-sublicensable "except to subcontractors approved by Garmin"; data only for display in our app, within law and each user's consent | List OpenAI, Cloudflare, Neon and Resend as subprocessors in the Starter application |
| §6.4 / brand guidelines | Any display of Garmin data **to third parties** needs Garmin attribution | "Garmin" attribution on Garmin-sourced data in the friends feed, together cards, postcards and shared Wrapped |
| §6.6 | 30 days' notice to Garmin before new display formats that carry attribution | Mention the friends feed and postcards in the application |
| §15.4 | Privacy policy, consent with easy withdrawal, access/erase/export rights | Mostly done: `/privacy`, Settings → Download my data / Delete account |
| §15.5–15.6 | Don't sell the data; don't modify users' data at Garmin | We don't |
| §16.11 | This PDF names *Garmin China Shanghai RHQ* and PRC law | Check which entity the portal's click-through names |

**Changes to make before any non-Laszlo Garmin user** (small, and none of them
depend on hosting):
1. ✅ *Done 11 Nov (see CLAUDE.md, "Garmin AI consent").* **AI consent for Garmin data**: an unticked checkbox when connecting Garmin
   ("Let the AI coach read my Garmin data"), stored with time and policy version.
   A switch in Settings withdraws it. Without consent, `CoachData`, debriefs, week
   fills and the Sunday re-plan skip Garmin-sourced rows, and the coach says why.
2. ✅ *Done 11 Nov; processors table now lists Cloudflare + Neon, so confirm it at deploy.* **`/privacy`**: a heading literally called "AI transparency statement" (the
   current "How the AI coach uses your data" section is most of it), naming Garmin
   data, the consent and how to withdraw it. Add Cloudflare and Neon to the
   processors table at the move.
3. Garmin attribution on shared/friend displays (§6.4).
4. Apply for Starter with the subprocessor list. Until approved: Garmin →
   intervals.icu for friends.

### 3.7 Outbound
- **Email:** Resend over `fetch` (free: 3,000 a month, 100 a day). That covers ~25
  athletes, since nudges are push-only. Past that, Resend Pro ($20) or Amazon SES
  (~$0.10 per 1,000). nodemailer/Mailpit stays dev-only (dynamic import, not in
  the Worker bundle).
- **Web push:** VAPID with a new production key pair. If `web-push` doesn't run on
  `nodejs_compat`, replace it with a ~150-line WebCrypto implementation (ECDH +
  aes128gcm), tested against the existing push tests.
- **Weather:** Open-Meteo as today. Its free tier is non-commercial, so this is
  fine while the app is free for friends.

## 4. Storage budget

| Athletes × years | Postgres | R2 streams | Fits free? |
|---|---|---|---|
| 6 × 2 (today, after migration) | ~45 MB | ~20 MB | Yes (Neon 1 GB, R2 10 GB) |
| 25 × 3 | ~0.35 GB | ~0.25 GB | Yes |
| 300 × 3 | ~4 GB | ~3 GB | R2 yes; Neon ~$1.40/mo storage |

From 365 MB today to ~45 MB in Postgres, with every feature kept. The only data
dropped is what we never read: beat-to-beat HRV, device info, L/R balance, FIT
records after 14 days.

## 5. Cost

| | 6 athletes | ~25 | ~300 |
|---|---|---|---|
| Workers Paid (includes Queues, DOs, Hyperdrive, logs, 30M CPU-ms) | $5 | $5 | ~$5–10 |
| Neon | $0 (~50 of 100 CU-h, with the scheduler) | $0 up to ~20 athletes; then Launch ~$11–14 | ~$20–30 (Launch) |
| R2 | $0 | $0 | $0 |
| Resend | $0 | $0 | $20 (or SES ~$1) |
| GitHub Actions, Sentry, uptime monitor | $0 | $0 | $0 |
| Domain (optional; `*.workers.dev` works) | ~$1 | ~$1 | ~$1 |
| **Total hosting** | **~$5–6** | **~$6–20** | **~$45–60** |

### 5.1 Is Neon's free plan enough?

Storage, yes, for a long time (1 GB per project; §4). **Compute is the limit**:
100 CU-hours a month, and the smallest compute is 0.25 CU, so that's **400 awake
hours ≈ 13 h a day**. Neon sleeps 5 min after the last query. Past 100, Neon
**suspends the database until the next month** (or until you upgrade). And every
branch's compute counts toward the same project allowance.

Simulated over 30 days (5-min sleep tail; each athlete opens the app 4 times a day
for 3 min, spread over hours like the real `ai_usage_log`; script:
`tmp/neon_sim.py`, numbers ×1.1 for autoscaling spikes):

| Athletes | 15-min tick touching the DB | same, hourly at night | **event-driven** (Scheduler DO, §3.3) |
|---|---|---|---|
| 6 | 95 CU-h (11.5 h/day): **runs out in a bad month** | 77 | **48** |
| 10 | | | 67 |
| 15 | | | 85 |
| 20 | | | 99: the edge |
| 25 | 132 | 112 | 107 → Launch ~$11 |
| 100 | 179 | 148 | 146 → ~$15 |
| 300 | 198 | 164 | 160 → ~$17 + storage |

So:
- **With the Scheduler DO, Neon free fits up to ~15–20 athletes.** A plain tick
  that queries Postgres every 15 min uses the whole allowance with 6 athletes,
  which is why the scheduler is in the design.
- Past that, Launch costs **$0.106 per CU-hour** with no minimum, about $11–15 a
  month for 25–100 athletes. Moving is a plan switch in the console; nothing
  changes in code.
- **Staging goes in a separate Neon project** (free gives 100 projects, each with
  its own 100 CU-h). Branches inside the prod project would eat prod's allowance.
- Guards: cap autoscaling at 0.5 CU; Neon usage alert at 70 CU-h; set
  `idle_in_transaction_session_timeout = 30s` (an open transaction keeps the compute
  awake); no keep-alive pings on the pool. The spike checks that Hyperdrive's
  idle pooled connections don't keep Neon awake (G8).
- Cold start: the first query after a sleep takes ~0.3–0.5 s extra (the first page
  of the morning).

**If you'd rather stay at $0 for longer:** Supabase's free plan has **no
compute-hour cap** (an always-on small instance, so no cold starts either), but it
has a hard **500 MB** database limit (it goes read-only past that), no branching,
no backups on free, a pause after 7 idle days (the tick prevents that), and the
next step is **$25/month** flat. With streams in R2 we'd fit ~25 athletes × 3 years
(~0.35 GB). Neon is the better default because its cost grows smoothly ($0 →
$11 → $17) and branches give us previews. The switch either way is a `pg_dump`
and a new `DATABASE_URL`.

### 5.2 Other database options

| Option | Cost | Verdict |
|---|---|---|
| **Neon** (free → Launch) | $0 to ~15–20 athletes, then ~$11–17/mo | **Keep.** Postgres as today, branches for staging, cost grows smoothly |
| Supabase free → Pro | $0 to ~25 athletes (500 MB hard limit, read-only past it), then $25/mo | Good if $0 matters most: no compute cap, no cold starts. No branching, no backups on free, pauses after 7 idle days (the tick prevents it) |
| PlanetScale Postgres (single node) | ~$5/mo flat (no HA; included storage unverified) | A flat-price escape if Neon compute climbs; always warm. No free tier |
| **Cloudflare D1** (SQLite) | Inside the $5 Workers plan | **No.** It's a rewrite: 25 migrations and every schema file (pg-core → sqlite-core), 22 files of raw SQL, 49 jsonb operators in 15 files, 68 Postgres-only constructs (`SKIP LOCKED`, `percentile_cont`, `date_trunc`, `distinct on`…), and D1 has no interactive transactions (the rate limiter and job claiming need them). That's the "complete rehaul" we're avoiding |
| Postgres on a VPS via Hyperdrive + Cloudflare Tunnel | Hetzner CAX11 €6.49 (if orderable) / DO 1 GB $6 | Works: no compute cap, always warm, Hyperdrive connects to it privately. But we'd own patching, disk, backups and uptime for health data again. Worth it only past ~100 athletes, if managed Postgres gets pricey |
| The existing $4 droplet (Postgres only) | $0 extra | No: Ubuntu 20.04 without Pro (no security updates), 461 MB RAM shared with other apps |

The switch between any two Postgres options is `pg_dump` + a new Hyperdrive
origin. Nothing in the app changes, so starting on Neon free is low-risk.

OpenAI stays the real variable cost, capped per athlete by `COACH_MONTHLY_BUDGET_USD`.

## 6. Deploys and operations

| Concern | How |
|---|---|
| **CI** (every PR) | GitHub Actions: `vitest`, `nuxt typecheck`, `eslint`, `nuxt build` (preset `cloudflare_module`), bundle-size check |
| **Preview** (every PR) | `wrangler versions upload` to a `triplan-staging` Worker bound to a **separate Neon project** (`triplan-staging`, so it doesn't use prod's compute allowance), whose `staging` branch is reset from a `seed` branch with test users before each run (never a copy of prod health data). The Playwright smoke (`docs/AUDIT_2026-10.md` pattern) runs against the preview URL. Previews sit behind **Cloudflare Access** (free ≤ 50 users) |
| **Deploy** (merge to `main`) | `db:migrate` against Neon `main`, then `wrangler deploy`. Migrations are **expand-only** (add, backfill, then drop in a later release), so the previous version still works during and after a rollback |
| **Rollback** | `wrangler rollback` (seconds). Data: Neon instant restore within 6 h; nightly dumps beyond that |
| **Backups** | Nightly Action: `pg_dump -Fc` → `age` encrypt → R2 `triplan-backups` (~1 min of the 2,000 free minutes). Monthly restore test into a Neon branch, run by the same Action |
| **Dependency updates** | Renovate, grouped weekly; patch/minor auto-merge when CI + preview smoke are green. Bump `compatibility_date` quarterly. **No OS to patch** |
| **Secrets** | `wrangler secret` (OpenAI, Resend, better-auth secret, Garmin encryption key, VAPID private key, Google OAuth). GitHub holds only the Cloudflare API token and the Neon connection string for migrations |
| **Logs / errors** | Workers Logs (7 days) + `@sentry/cloudflare` (free 5k errors/month) |
| **Uptime** | `GET /api/health` checks DB ping, last-tick age (< 20 min) and dead-letter count. Watched by UptimeRobot free (5-min checks); failures go to email + admin push |
| **Cost guard** | Cloudflare and Neon usage alerts, plus the existing AI cost page |
| **Ops scripts** (`server/scripts/*.ts`) | Run from a laptop with `DATABASE_URL` = Neon and R2 S3 keys in `.env`. Unchanged otherwise |
| **Local dev** | Unchanged: `npm run dev` on Node, Docker Postgres, Mailpit. An inline job adapter runs enqueued jobs immediately, and the Nitro tasks still work in dev |

## 7. Code changes (all keep 100 % of features)

Platform-independent first (they also make fallback B work):
1. **Compact streams → R2** (`shared/streams/compact.ts`, `garmin/activityStreams.ts`,
   `garmin/sync.ts` recompute path): codec + parity tests, resumable backfill from
   `garmin_fit_files`, then drop that table. A small `blobStore` interface (R2
   binding in prod, R2 S3 API for scripts, local folder in dev).
2. **Jobs** (`server/jobs/`): registry of kinds → handlers, `enqueue(kind, payload)`
   with Queue and inline adapters, one `tick`. Moves the 10 tasks over one by one.
3. Pruning job; `/api/health`.

Workers-specific:
4. `server/db/client.ts`: Hyperdrive connection string; a **per-request** client via
   `AsyncLocalStorage`, since Workers don't allow a socket opened in one request
   to be used in another. `useDb()` keeps its signature, so no call sites change.
5. Module-level `inFlight` promise maps (`records/build.ts`, `wrapped/service.ts`)
   become request-scoped, for the same reason. Pure caches can stay.
6. Coach `CoachThread` Durable Object (§3.4); `coach/threads/[id]/stream.post.ts`
   forwards to it.
7. `web-push` check, or the WebCrypto replacement; mailer dynamic import.
8. `wrangler.jsonc`: bindings (`HYPERDRIVE`, `STREAMS`, `BACKUPS`, `JOBS` + DLQ,
   `COACH_THREAD`), Smart Placement, observability, `nodejs_compat`; build preset
   only for prod (`NITRO_PRESET=cloudflare_module`).
9. Dev-only fs readers (`admin/analyses`, `learn/disk.ts`) disabled in prod.

Estimate: 1–2 days for (1), 1 day for (2–3), 2–3 days for (4–9) including the spike.

## 8. Spike first: go/no-go gates (1 day, after step 2)

Deploy the current app to a throwaway Worker + Neon branch and check:

| # | Gate | Pass |
|---|---|---|
| G1 | Build deploys; script startup | < 1 s startup, bundle < 64 MiB |
| G2 | Warm SSR from Bucharest: `/`, `/plan`, `/activities/:id`, `/fitness` | p95 < 400 ms |
| G3 | Coach turn over SSE; close the tab mid-turn, reopen | Reply completes and is saved (DO) |
| G4 | Login (email + Google), web push to the S24, one Resend email | All work |
| G5 | Laszlo's Garmin incremental sync as a queue job | < 15 min wall, < 30 s CPU, < 128 MB |
| G6 | History import batch of 40 FIT files; the biggest (1.8 MB) FIT | < 30 s CPU, < 128 MB |
| G7 | Progress page and records rebuild over all history | < 128 MB |
| G8 | Leave the app idle 15 min with Hyperdrive bound; watch the compute state in the Neon API | Compute suspends ~5 min after the last query |

If G5–G7 fail on memory, move only the heavy job kinds to a Cloud Run job (same
queue message shape). If G1–G4 fail, take option B whole. Steps 1–3 carry over
either way.

## 9. Build order

1. Compact streams → R2 behind `blobStore` (works on local disk until hosting exists).
2. Jobs registry + tick + inline adapter (the Scheduler DO in prod; its due-logic
   is a pure function, so dev can run it in-process); move the tasks; pruning;
   `/api/health`. Separately, and before any non-Laszlo Garmin user: the four
   Garmin-terms changes in §3.6.
3. Spike (§8), decide A or B.
4. Workers port (§7.4–9).
5. Production: Neon projects `triplan` and `triplan-staging` (Frankfurt; staging has the `seed`/`staging` branches), R2 buckets with
   lifecycle rules, Hyperdrive, Queue + DLQ, secrets (new VAPID pair, `APP_URL`,
   `BETTER_AUTH_URL`, Google OAuth redirect), domain + Resend domain verification.
6. CI/CD, previews, nightly backup + restore test, Sentry, uptime.
7. Cutover: `pg_dump` local → Neon, streams backfill to R2, smoke on prod, invite
   the athletes, stop local cron.
8. Garmin Starter webhooks once approved (§3.5–3.6).

Open questions for Laszlo:
- **Domain:** is `triplan.app` (the VAPID placeholder) owned? Resend needs a
  verified sending domain; the app itself can run on `*.workers.dev`.
- **Garmin Starter application:** it needs a public website and privacy policy
  (we have `/privacy`). When applying, read the portal's click-through terms for
  the unverified "AI knowledge base" wording (§3.6).

Sources: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/),
[Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/),
[Workers Node.js compatibility](https://developers.cloudflare.com/workers/runtime-apis/nodejs/),
[Hyperdrive pricing](https://developers.cloudflare.com/hyperdrive/platform/pricing/),
[Nitro Cloudflare preset](https://nitro.build/deploy/providers/cloudflare),
[Neon pricing](https://neon.com/pricing), [Neon plans](https://neon.com/docs/introduction/plans), [What keeps a Neon compute awake](https://dev.to/devopsdaily/what-keeps-a-neon-compute-awake-and-what-it-costs-3p3h),
[Neon history window](https://neon.com/docs/postgres/backup-restore/history-window),
[Cloud Run pricing](https://cloud.google.com/run/pricing),
[Hetzner price adjustment](https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/),
[Hetzner availability report](https://www.bitdoze.com/hetzner-cloud-cost-optimized-plans/),
[Oracle free tier cut, InfoQ](https://infoq.com/news/2026/07/oracle-cloud-free-tier-limits/),
[Oracle Always Free resources](https://docs.oracle.com/en-us/iaas/Content/FreeTier/resourceref.htm),
[Resend pricing summary](https://www.activepieces.com/blog/resend-pricing-2026-free-tier-plans-and-limits),
[Garmin developer program, Oct 2026](https://www.dcrainmaker.com/2026/10/garmin-connect-api-revamps-connect-developer.html), [Garmin Connect Developer Program Agreement Rev. B](https://www8.garmin.com/en-US/GARMINCONNECTDEVELOPERPROGRAMAGREEMENT/GARMINCONNECTDEVELOPERPROGRAMAGREEMENT_EN.pdf), [Garmin program tiers](https://developer.garmin.com/gc-developer-program/overview/), [Supabase pricing summary](https://www.activepieces.com/blog/supabase-pricing-free-tier-limits-pro-costs-egress).
