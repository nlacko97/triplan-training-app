# TriPlan: agent guide

AI-coached triathlon training app. Nuxt 3 (srcDir `app/`, compatibilityVersion 4) + Nitro + Drizzle/Postgres + Tailwind. Data comes from intervals.icu (activities, wellness, streams, curves); AI is OpenAI (plan generator `gpt-5-mini`, coach `gpt-5-mini` with strict structured outputs, override with `COACH_MODEL`).

**Read `docs/AUDIT_2026-10.md` first.** It describes the October 2026 overhaul: what changed, why, and the open follow-ups. `APPLICATION_REVIEW.md` is the older June review; much of it is now done.

## Commands

```bash
npm run dev                         # local dev (Postgres on :5433 via docker-compose)
npx vitest run                      # unit tests (keep green)
npx nuxt typecheck                  # must report 0 "error TS"
npx eslint app server shared        # 0 errors (1 intentional v-html warning on admin/analyses)
npx nuxt build                      # production build
node --env-file=.env .output/server/index.mjs   # run the build (it does NOT read .env by itself)
npm run db:migrate                  # apply migrations
npx drizzle-kit generate --name x   # generate a migration after editing server/db/schema/*
npx tsx server/scripts/renormalize.ts [--refetch-days N | --fit-backfill] [--user ID]
npx tsx server/scripts/garmin-sync.ts --user ID [--connect-env] [--from YYYY-MM-DD] [--max-fit N] [--recompute | --recompute-local | --project] [--seed-thresholds]
npx tsx server/scripts/load-parity.ts --user ID [--from YYYY-MM-DD]   # in-house load vs intervals.icu
npx tsx server/scripts/coach-tools.ts --user ID [--all | <tool> '<json>' | --list]   # call the coach tools on real data
npx tsx server/scripts/import-notes.ts --user ID --file notes.json [--apply]           # seed the athlete notebook
npx tsx server/scripts/week-fill.ts --user ID [--outline f.json --apply | --fill N [--context "…"] | --accept DRAFT [--push]]  # rolling plans
npx tsx server/scripts/coach-eval.ts --user ID [--dry-run | --yes] [--model M] [--only 3,7]   # replay tmp/coach-eval/questions.json (spends money)
npx tsx server/scripts/sunday-replan.ts --user ID [--dry-run] [--force-time] [--no-email] [--next-week N --review-week M]   # Sunday re-plan (use RESEND_API_KEY= to log email)
npx tsx server/scripts/wrapped.ts --user ID [--year 2026] [--build [--force]]   # Season Wrapped facts; --build writes the row + story
npx tsx server/scripts/friends-smoke.ts [--a ID] [--b ID]   # Friends end-to-end on the local DB (cleans up after itself)
```

## Conventions you must follow

- **Workout queries:** every `intervals_icu_workouts` query goes through `server/utils/workouts.ts` → `userLiveWorkouts(userId)` / `liveWorkouts()`. Rows are tombstoned (`deleted_at`), never hard-deleted.
- **Activity links:** use the intervals.icu external id: `/activities/${a.externalId}` (e.g. `i193348048`). Never use the DB row id (that bug broke links once already).
- **"Today":** never use `new Date().toISOString().slice(0,10)` (it's UTC; the athletes are in Europe/Bucharest).
  - Server: `loadAthleteToday(userId)` / `loadAthleteTimezone(userId)` from `server/utils/athlete-tz.ts` (intervals → Garmin → user setting → UTC), or `localTodayIso(tz)` from `server/utils/date-tz.ts` with that tz. Never read `intervals_icu_config.timezone` alone: Garmin-only athletes have no intervals config.
  - Client: `localTodayIso()` from `app/utils/date.ts`.
- **Effective plan:** apply coach/UI overrides with `server/utils/plan-merge.ts` → `mergePlanSessions`.
  - `custom_workouts` payloads override `plan_sessions`; `{deleted:true}` soft-deletes a session.
  - `session_schedule_overrides` holds moves.
- **Plan rules:** hard-day stacking and load caps live in `shared/planRules.ts`, shared by the coach policy, the week board and `move.put.ts`. A whole proposed week is judged with `evaluateWeek` (`server/services/plan/weekRules.ts`).
- **Rolling plans:** `fillMode: 'rolling'` saves only the outline (`plan_weeks` + `generation_meta.outline`); each week is drafted by `fillWeek` (`server/services/plan/weekFill.ts`: coach-tool context + athlete notes → WorkoutSpecs → `checkWorkout` + plan rules → at most one retry) into `plan_week_drafts`, and `acceptWeekDraft` (`weekDraft.ts`) writes it into the plan (soft-deletes what it replaces, keeps logged sessions, optional push).
- **Fitness (CTL/ATL/TSB):** use `server/services/insights/fitness.ts`, which prefers intervals' daily wellness `ctl`/`atl`. Don't write another EWMA.
- **Training load (in-house):** `shared/load` reproduces intervals' three models (power TSS, run/swim pace load, HRSS from Banister TRIMP over *moving* samples). Thresholds for a date come from `server/services/load/thresholds.ts` (`athlete_threshold_history`, carried forward; resting HR from that day's wellness). Never compute load with today's thresholds for an old activity. Bump `LOAD_ENGINE_VERSION` when the math changes; `garmin-sync.ts --recompute` replays it.
- **Garmin direct (Personal API):** everything goes through `server/services/garmin/` (client, sync, normalize, FIT streams). Tables: `garmin_config` (encrypted key), `garmin_activities` (raw `summary` + engine `computed`), `garmin_fit_files`, `garmin_daily` (raw + normalized `GarminDay`). Garmin's activityId is intervals' `raw->>'external_id'` (not the `external_id` column). The activity list 500s on pages ≥ 50; keep the adaptive page size. Multisport legs (`summary.parentId`) all download the whole race file, so it's stored once under the parent and each leg's streams are sliced to its window; the parent itself carries no load. Same-sport activities overlapping ≥ 50% (watch + Edge) are device duplicates: `computed.duplicateOf`, load null (`dedupe.ts`). Check parity with `npx tsx server/scripts/load-parity.ts --user <id>`.
- **Garmin-only athletes (no intervals.icu):** `server/services/garmin/project.ts` projects Garmin rows into `intervals_icu_workouts` / `intervals_icu_wellness` with `source = 'garmin'` (external id `g<activityId>`, `raw` null), so readers need no Garmin branch. It runs after each Garmin sync; connecting intervals retires it. Re-project without the API: `garmin-sync.ts --user ID --project`. These users have no ctl/atl anchors, so series builders pass `seed: loadColdStartSeed()` (`insights/fitness.ts`) instead of starting at 0. Anything that would call intervals for a row with `source = 'garmin'` reads the stored FIT file instead (`loadGarminStreamFields` in `garmin/activityStreams.ts`; pool swims get a distance stream from their lengths): coach-tool streams, durability, ghost routes. Workout settings fall back to the app's thresholds (`getWorkoutSettings` source `'app'`). The load pass also stores per-activity best efforts on `computed.bests` (`garmin/bests.ts`, bump `BESTS_VERSION` to recompute; `garmin-sync.ts --recompute-local` replays it offline), which the PR wall (`records/streamCurves.ts`) and threshold detection (`thresholds/garminSource.ts`) use in place of intervals' curves. Scheduled tasks (reconcile, durability, threshold detection) cover Garmin-connected users too.
- **Coach tools + notebook:** any AI coach (in-app agent, `/api/mcp`) reads athlete data only through `server/services/coachTools/` (zod v4 tool definitions, handlers read a per-user `CoachData`, never SQL from the model, outputs < 2k tokens). Write tools only return proposals; `POST /api/coach/proposals/apply` applies them after the athlete confirms. Draft tools (`kind: 'draft'`: `draft_week`, `draft_session_edit`, in `coachTools/tools/workouts.ts`) save `plan_week_drafts` through `ToolContext.drafts`, which the athlete accepts on the Plan page; `/api/mcp` exposes read + draft tools. The notebook is `coach_notes` (`server/services/notes/`, Settings → What my coach knows); archive, never delete. Analysis rules from the analyze-training skill live in `coachTools/streams.ts` and `swimSets.ts` (decoupling `reliable` flag, auto-laps are not structure, no pool HR, `fixed_altitude` warning, 100 m swim splits).
- **In-app coach (agent):** `server/services/coachAgent/` runs an OpenAI Responses API loop over the coach tools (`agent.ts`; `store: false`, encrypted reasoning carried between rounds, max 8 tool rounds). `turn.ts` stores the thread turn; `/api/coach/threads/:id/stream` streams it as SSE. Proposals become `coach_actions` cards (`cards.ts`): plan edits (`propose_plan_changes`, checked by `coach/policy.ts`) apply through `coach/apply.ts`; note / threshold / week cards through `coachTools/apply.ts`; all have undo. Every AI call logs `cost_usd` (`server/utils/ai-pricing.ts`, keep prices current); `budget.ts` switches chat to the cheap model past `COACH_MONTHLY_BUDGET_USD`. Default model `gpt-6-luna` (reasoning medium). Small models fail on raw data, so tools return answer-shaped facts (`get_activity_detail` `reps` = work intervals from intervals.icu or watch laps, never km splits), and `verify.ts` sends a reply back once if it quotes a pace/HR/watt found nowhere in the turn's data. After any prompt or tool change run `coach-eval.ts --yes` (~$0.05 for 15 questions on luna; pass/fail checks in `tmp/coach-eval/questions.json`).
- **Debriefs:** sync calls `afterActivitySync` (`server/services/debrief/run.ts`): today's and yesterday's activities get a queued `activity_debriefs` row, then facts (coach tools) + a 2–4 sentence summary (cheap model). The athlete's "how did it feel?" (RPE + a line) lives on that row, never in the activity payload; `get_activity_detail` returns it as `athleteFeedback`.
- **Readiness / HRV baseline:** use `shared/readiness.ts` (7-day mean vs 60-day baseline ± 0.75 SD, plus a staleness flag).
- **Colours:** use the CSS-variable tokens in `app/assets/css/main.css` (`--surface`, `--ink`, `--mute`, `--line`, `--accent`, `--positive`, `--warn`, `--danger`, `--sport-*`).
  - Dark mode exists, so never hard-code hex.
  - `app/utils/sport.ts` is the single source of sport colours, labels and icons.
- **Dialogs:** destructive confirms use `useConfirm()`, not `window.confirm`.
- **Hydration:** `useAsyncData(..., { server: false })` has status `'idle'` during SSR. Treat it as loading, or wrap the widget in `<ClientOnly>`, to avoid hydration mismatches.
- **Workout text (intervals.icu syntax):** parse with `shared/workout/parse.ts`, resolve with `shared/workout/resolve.ts`.
  - Never write another parser. The grammar is pinned by a golden corpus captured from intervals' own parser (`tests/unit/fixtures/intervals-parse.json`); add new edge cases with `node --env-file=.env scripts/intervals-parse-corpus.mjs extra.json`.
  - `target.workoutText` on a plan session is the source of truth (pushed verbatim); `structure.blocks` is derived from it (`shared/workout/blocks.ts`).
  - Code and AI never write workout text by hand. They fill a `WorkoutSpec` (`shared/workout/spec.ts`, strict-mode schema), run `checkWorkout` (`shared/workout/check.ts`: auto-fixes, then `problems` for the author), and use its `text`, which comes from `serializeWorkout` (round-trip tested against the corpus). Swim rests must be `intensity=rest` to be Garmin rest steps; swim pace targets don't reach the watch.
  - Pushes go through `sendAndRecord` in `server/services/sync/workoutPush.ts` so `workout_pushes` stays in sync (stale/parse-mismatch status, delete-on-session-delete).
- **Feature wall:** `/admin/features` (admin only): upvotable idea cards with comments and "build on this" additions. Tables `feature_ideas` / `feature_votes` / `feature_comments`, service in `server/services/features/`, shared types in `shared/schemas/features.ts`. `visibility = 'public'` is only a flag until an athlete-facing wall exists (`listFeatures({ adminView: false })` already filters on it). Seed or re-seed with `npx tsx server/scripts/seed-feature-wall.ts` (idempotent by slug).
- **Notifications:** send through `notify()` (`server/services/notifications/send.ts`): it checks `notification_prefs` (no row = all on; `sunday_replan` turns the whole Sunday re-plan off, `friend_email` gates friend emails) and dedupes on `(user_id, dedupe_key)` in `notification_log`. Email only (Resend). `.env` has a real `RESEND_API_KEY`: run scripts with `RESEND_API_KEY=` to log instead of send.
- **Sunday re-plan:** task `plan:sunday-replan` (hourly) → `runScheduledSundayReplans` (`server/services/plan/sundayReplan.ts`). Acts on the athlete's local Sunday 18:00–23:59, rolling plans only (others get a review-only email), and never replaces a pending `plan_week_drafts` row. Context and the athlete-facing `why` lines come from the pure, tested `buildSundayContext` (`sundayContext.ts`, no model); the draft is marked `summary.trigger = 'sunday'` (+ `why`, `reviewWeek`), never a new `source`. Nothing is applied; `Fill.vue` shows the banner. A real run is ~100 s: use `--next-week N --review-week M` on a free week and discard the draft afterwards.
- **Season Wrapped:** `server/services/wrapped/` (`compute.ts` pure → `WrappedData` in `shared/schemas/wrapped.ts`; bump `WRAPPED_DATA_VERSION` on shape changes), rows in `season_recaps`. Never put health data or notebook text in `WrappedData`. Lift-assisted ski days and transition laps are excluded from totals. The story (cheap model, `season_wrapped`) sees only the facts and every number is checked (`unsupportedNumbers`), one retry, then a template. Shared recaps are frozen until "Update"; `GET /api/wrapped/public/:token` is unauthenticated and returns only `share_options` sections with ids/titles stripped. Slides are a fixed 1080×1920 canvas in `app/components/wrapped/` (tokens only); PNG export via `html-to-image` (`export.ts`).
- **Friends (privacy rule):** a friend never sees HRV, sleep, resting HR, wellness, weight, cycle, notes, debriefs, RPE, coach chat, the plan, maps/GPS or average HR. Every friend-facing read goes through `visibleFriendActivities` (`server/services/friends/feed.ts`), which applies the *owner's* share level (`friendships.a_shares/b_shares`) and projects with the allow-list `projectActivity` (`shared/friends.ts`). Never spread an activity payload into a friend response. Email invites are single-use and also let that address sign up past `SIGNUP_ALLOWED_EMAILS` (`signupPermitted` in the auth hook); invite creation never reveals whether an email has an account.
- **Shared sessions ("train with…"):** relative-target intervals text resolves per athlete; absolute targets only warn (`findAbsoluteTargets`). Accepting adds a plan session through `insertCustomSession` (`server/services/plan/customSession.ts`) with `target.sharedSessionId`; conflicts from `evaluateWeek` are warnings. Cancel/decline soft-deletes via `{deleted:true}`.
- **Migrations:** edit `server/db/schema/*.ts`, run `drizzle-kit generate`, review the SQL, then `db:migrate`. With parallel agents, only one should generate migrations.

## Athlete data and coaching questions

Use the `analyze-training` skill (`.claude/skills/analyze-training/`) for any question about a real athlete's sessions, recovery or week plan. It covers DB access (`docker exec -i triplan-v3-postgres psql -U triplan -d triplan`; host `psql` isn't installed), streams (`get-streams.mjs`), swim reps (`swim-sets.mjs`) and reading the previous session's transcript.

## Data gotchas (verified against real data)

- **Normalized payload, raw kept.** `intervals_icu_workouts.payload` is the normalized `Activity` (`server/services/sync/normalize.ts`). `raw` holds the original intervals JSON, so normalizer fixes can be replayed with `renormalize.ts`.
- **RPE.** `perceivedExertion` comes from intervals `icu_rpe` (1–10). `session_rpe` is RPE × minutes; it's kept separately as `sessionRpe`.
- **IF.** `intensity` is stored as an IF fraction (0.67). intervals sends a percentage (67.09).
- **Elevation.** `elevationGainM` prefers the watch's FIT `total_ascent` (`fit_summary` column, `elevationSource: 'device'`). intervals' own gain over-reads flat runs about 3× and is kept as `elevationGainIntervalsM`.
- **Pace.** Pace and moving time come from intervals `moving_time`, so all paces are moving-time based. `elapsedTimeSec` is kept separately.
- **Wellness fields.** Wellness uses `hrvRmssd`, `restingHr`, `sleepDurationSec` and `sleepScore`. There is no `hrv` or `sleepHours`. `readiness` is always null. `mood` is numeric 1–4 (1 = great).
- **Power curves.** intervals power curves truncate to whole watts. Records re-derive bike power bests from streams (`server/services/records/`).
- **Swim pace curves.** These are polluted by pool-length glitches, so records filter them relative to CSS.
- **Run dynamics / device metrics.** Payload fields `groundContactMs`, `verticalOscillationMm`, `stepLengthM`, `runPowerW`, `trainingEffectAerobic` etc. come from intervals' summary or the v2 FIT summary. Intervals sends no run power or EF, so both are derived. Judge form with `server/services/technique/` (pace-adjusted), never raw trends.
- **Sport mapping.** WeightTraining → strength, RockClimbing → climbing, Walk/Hike → other (not run).

## Verifying UI changes

Unit tests aren't enough for pages. Build, run the output, and use the Playwright smoke pattern described in `docs/AUDIT_2026-10.md`. It mints a temporary better-auth session for a real local user and loads pages in light desktop and dark 390px. Read the screenshots, and check for console errors, hydration mismatches and horizontal overflow.

Don't run destructive git commands, and only commit when asked.
