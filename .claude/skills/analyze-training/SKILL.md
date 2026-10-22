---
name: analyze-training
description: Analyze a triplan athlete's training load, recovery, pace/HR trends, session details, and sport-specific (triathlon) context. Reads directly from local Postgres. Writes a markdown report to tmp/analyses/. Use when the user asks to analyze a user's training, look at load/recovery/fatigue, check pace or HR trends, deep-dive a specific session, or assess whether someone is overreaching/undertrained. Also use for conversational coaching of Laszlo or Emma: "how did my swim/run/ride go", "look at today's session", "plan my week", "what should I shift around", "compare to last week's sets". Trigger phrases include "analyze training for user X", "how is user X's recovery", "pace/HR trends for user X", "deep-dive session N", "is user X overreaching".
---

# analyze-training

Pull an athlete's recent training and wellness from local Postgres, compute load/recovery/trend stats, frame against their plan and A-race, and save a markdown report.

## Conversational coaching mode (most common use)

Most requests are coaching chats ("how did today's swim go, and what should my week look like?"), not report requests. In that mode:
- **Context first:** read the newest week memory (`laszlo-week-*.md`) and the latest session transcript (see the `check-previous-session-transcript` memory). The extraction snippet is in **Previous-session context** below.
- **Known athletes:** Laszlo `5HVcEhpsxKLS8gabSoKgGnkZvMXSwnAQ`, Emma `1RbFc5rmW626ctuzrRFbZ15Thbh9buex`. Don't resolve them again each time. Today's workouts for both: `SELECT user_id, external_id, sport_type, payload->>'distanceM', payload->>'movingTimeSec', payload->>'trainingLoad' FROM intervals_icu_workouts WHERE workout_date >= CURRENT_DATE - 7 AND deleted_at IS NULL ORDER BY user_id, workout_date`.
- **Answer in chat. Don't write a report file** unless one is asked for. Save agreed week plans and new test results to memory.
- **Put the full answer in the message text before calling `wrap_up`.** If wrap_up carries a question, it ends the turn, and any analysis not already written is never shown. This happened once: the user got only a question box.

## Inputs

The skill is invoked from a natural-language prompt that names the athlete, the time window, and what to look at. Don't impose a fixed flag syntax — parse all three from the prompt.

### Athlete
The user identifies the athlete by id, email, name, or phrasing like "user 1". Resolve against the `user` table; if ambiguous, ask. If missing entirely, ask.

### Window — parse from the prompt
The window is whatever the user asked for. There is no default. If the prompt doesn't specify one, ask before running. Accept any of:

- Relative: "last week", "past 7 days", "last 14 days", "last month", "last 6 weeks", "last 90 days", "year to date", "since the start of the plan", "since the last A-race", "since their last test", "this build block"
- Absolute: "March", "Q1", "2026-03-01..2026-04-15", "from March 1", "between Jan 1 and Feb 28"
- Anchored: "the week ending Sunday", "their last long ride", "the 4 weeks leading up to race X"

Resolution rules:
- "Last week" = most recent ISO week (Mon–Sun) that has ended, not the current in-progress week. If the user clearly means the trailing 7 days, use that and say so.
- "Last month" = previous calendar month, not 30 days.
- For plan-anchored windows ("since the plan started", "this build block"), pull dates from `training_plans` / `plan_weeks`.
- For "since last race/test", pull from `races`/`testing_history`.
- Always print the resolved range at the top of the report (`Window: <from> .. <to>  (N days, source: <how it was resolved>)`) so the user can see what you ran.

### Scope — what to include, parse from the prompt
**Only produce sections the user asked for.** Don't dump the full template every time. Map the question to the minimum useful set:

| User asks about... | Include |
| ------------------ | ------- |
| "training load", "fatigue", "overreaching", "form" | Load & recovery; brief adherence |
| "recovery", "sleep", "HRV", "ready to train" | Wellness summary + load context (TSB/ACR) |
| "pace trends", "is X getting faster" | Pace trends per sport + threshold context |
| "HR trends", "HR drift", "aerobic fitness" | HR-at-pace, decoupling, easy-day discipline |
| "deep dive session X" / "how was Tuesday's ride" | Single-session breakdown (incl. stream API) |
| "swim/bike/run specifically" | Just that sport's section |
| "how's the plan going", "adherence" | Plan adherence + phase framing |
| "race readiness", "are they on track for race X" | Phase framing + load + key-session adherence |
| "give me the full picture" / "everything" | Full report |

If the user asks something the skill can't answer from available data (e.g. "compare to last year" but the window predates intervals.icu sync), say so plainly instead of fabricating.

When in doubt about scope, ask one clarifying question rather than guessing wide.

## Database access

**zsh gotcha:** `P="docker exec -i …"; $P -c …` fails with `command not found` because zsh doesn't word-split variables. Use the `PSQL(){ … }` function below or write the full command inline.

- Connection (from `.env`, falls back to compose defaults): `postgres://triplan:triplan@localhost:5433/triplan`.
- **`psql` is usually NOT installed on the host — go straight to running it inside the container** (it's always available there). Don't waste a turn discovering `command not found`:

  ```bash
  docker exec -i triplan-v3-postgres psql -U triplan -d triplan -X -A -F $'\t' -c "select 1;"
  ```

  Define a shell function once and reuse it: `PSQL(){ docker exec -i triplan-v3-postgres psql -U triplan -d triplan -X -A -F $'\t' "$@"; }`
- Only if you specifically need the host `psql` (rare), resolve DATABASE_URL first:

  ```bash
  cd /Users/laszlonagy/Dev/triplan
  DB_URL="$(grep -E '^DATABASE_URL=' .env 2>/dev/null | head -1 | cut -d= -f2-)"
  DB_URL="${DB_URL:-postgres://triplan:triplan@localhost:5433/triplan}"
  psql "$DB_URL" -X -A -F $'\t' -c "select 1;"
  ```

- If it can't connect, check `docker compose ps`. If the `triplan-v3-postgres` container is not running, `docker compose up -d` and retry.

### Passing the user id — two gotchas (both cost real time if ignored)

1. **Don't name the shell variable `UID`** — it's a read-only reserved variable in bash/zsh; assigning to it errors (`bad math expression` / `readonly`). Use `U`, `UROW`, etc.
2. **The `-v uid=... :'uid'` psql-variable substitution is unreliable under `docker exec -i`** (the client-side `:'var'` interpolation frequently doesn't fire, throwing `syntax error at or near ":"`). **Prefer literal interpolation** of the id into the SQL from a shell variable instead:

  ```bash
  U='5HVcEhpsxKLS8gabSoKgGnkZvMXSwnAQ'
  PSQL(){ docker exec -i triplan-v3-postgres psql -U triplan -d triplan -X -A -F $'\t' "$@"; }
  PSQL -c "SELECT count(*) FROM intervals_icu_workouts WHERE user_id='$U' AND workout_date BETWEEN '2026-06-10' AND '2026-07-15';"
  ```

  The user id is a better-auth cuid (safe alphanumeric) — literal interpolation carries no injection risk here. The `:'uid'` / `:'from'` / `:'to'` forms in the recipes below still work with **host** `psql -v`, but when in doubt, interpolate literally.

## Resolve the athlete

```sql
SELECT id, email, name, "createdAt"
FROM "user"
WHERE email = :'input' OR id = :'input';
```

If multiple matches (shouldn't happen — email is unique in better-auth), ask the user to disambiguate. Print the resolved `id` and `email` once before pulling data.

## Data model the skill relies on

`intervals_icu_workouts(user_id, external_id, workout_date, sport_type, payload jsonb)` — `payload` matches the `Activity` type in `server/services/sync/normalize.ts`. Fields you'll read from `payload`:

- `sport` (`run` | `bike` | `swim` | `strength` | `ski` | `basketball` | `climbing` | `other`)
- `title`, `description`, `date`, `startTime`
- `durationSec`, `movingTimeSec`, `elapsedTimeSec`, `distanceM`, `elevationGainM`
- HR: `avgHr`, `maxHr`, `hrLoad`
- Power: `avgPower`, `weightedAvgPower` (NP), `powerLoad`
- Pace: `paceSecondsPerKm`, `gradeAdjustedPaceSecondsPerKm`, `avgSpeed` (m/s)
- Cadence: `avgCadence`
- Load/form: `trainingLoad`, `intensity` (IF **fraction**, e.g. 0.67), `atl`, `ctl`, `tsb`
- Subjective: `perceivedExertion` (icu_rpe 1–10), `sessionRpe` (RPE × min), `feel`
- Swim: `swimPoolLengthM`, `swimStrokesPerLength`, `swimSecPerLength`, `swolf`

`intervals_icu_workouts.fit_summary` (jsonb, from the original FIT): device totals, run form laps, and **`swim.lengths[]` = `{sec, stroke, strokes}`** per pool length. `raw` holds the original intervals JSON; `raw->'interval_summary'` gives a quick set structure (e.g. `"3x 400m 129bpm"`). There is **no streams table**; streams come from the intervals API (helpers below).
- Flags: `isRace`, `isTrainer`

`intervals_icu_wellness(user_id, entry_date, payload jsonb)` — fields:
`sleepScore`, `sleepDurationSec`, `restingHr`, `hrvRmssd`, `ctl`, `atl`, `weight`, `mood` (1–4, 1 = great), `motivation`, `soreness`, `fatigue`, `steps`, `notes`. `readiness` is always null. HRV baseline/readiness logic lives in `shared/readiness.ts` (7-day mean vs 60-day ±0.75 SD).

`athlete_metrics(user_id, payload jsonb)` — thresholds and derived zones:
`ftpWatts`, `ftpTestDate`, `cssSecondsPer100m`, `cssTestDate`, `run5kSeconds`, `run10kSeconds`, `thresholdPacePerKmSeconds`, `easyPacePerKmSeconds`, `maxHr`, `powerZones`, `paceZones`, `hrZones` (each zone band: `{name, low, high}` — for pace, low is faster).

`athlete_profiles(user_id, payload jsonb)` — `gender`, `dateOfBirth`, `heightCm`, `weightKg`, `maxHr`, `sportsBackground`, `identityText`, `contextText`.

`session_logs(user_id, plan_id, session_key, week_number, session_date, session_type, completed, skipped, actual_duration_min, rpe, notes)` — adherence + subjective.

`weekly_checkins(user_id, week_number, sleep, soreness, motivation, comments)` — weekly subjective.

`plan_sessions(plan_id, week_number, day_of_week, session_key, type, title, description, duration_min, target jsonb, scheduled_date, source)` — the plan.

`training_plans(id, user_id, name, start_date, end_date, weeks_count, status)` — `status = 'active'` for current. `plan_weeks(plan_id, week_number, phase, target_load, focus)` gives phase (`base|build|peak|taper|race|recovery`).

`reconciliation_matches(user_id, plan_id, session_key, status, primary_workout_id)` — links a planned session to the actual `intervals_icu_workouts.external_id`.

`races(user_id, name, distance, race_date)`, `plan_races(plan_id, race_id, priority)` — A/B/C-race targets.

`testing_history(user_id, test_type, value, unit, tested_at, notes)` — manual test entries.

## SQL recipes

Pass user id as `:'uid'` and dates as `:'from'`, `:'to'`. Use `psql -v uid='abc...' -v from='YYYY-MM-DD' -v to='YYYY-MM-DD'`.

**Sessions in window (one row per workout):**

```sql
SELECT workout_date,
       payload->>'sport' AS sport,
       payload->>'title' AS title,
       (payload->>'durationSec')::int AS dur_sec,
       (payload->>'distanceM')::numeric AS dist_m,
       (payload->>'elevationGainM')::numeric AS elev_m,
       (payload->>'avgHr')::numeric AS avg_hr,
       (payload->>'maxHr')::numeric AS max_hr,
       (payload->>'paceSecondsPerKm')::numeric AS pace_s_km,
       (payload->>'gradeAdjustedPaceSecondsPerKm')::numeric AS gap_s_km,
       (payload->>'avgPower')::numeric AS avg_w,
       (payload->>'weightedAvgPower')::numeric AS np_w,
       (payload->>'intensity')::numeric AS if_pct,
       (payload->>'trainingLoad')::numeric AS load,
       (payload->>'atl')::numeric AS atl,
       (payload->>'ctl')::numeric AS ctl,
       (payload->>'tsb')::numeric AS tsb,
       (payload->>'perceivedExertion')::numeric AS rpe,
       (payload->>'feel')::numeric AS feel,
       (payload->>'isRace')::boolean AS is_race,
       (payload->>'isTrainer')::boolean AS is_trainer,
       external_id
FROM intervals_icu_workouts
WHERE user_id = :'uid'
  AND workout_date BETWEEN :'from' AND :'to'
ORDER BY workout_date DESC, (payload->>'startTime') DESC;
```

**Wellness in window:**

```sql
SELECT entry_date,
       (payload->>'readiness')::numeric AS readiness,
       (payload->>'sleepScore')::numeric AS sleep_score,
       (payload->>'sleepDurationSec')::numeric / 3600 AS sleep_h,
       (payload->>'restingHr')::numeric AS rhr,
       (payload->>'hrvRmssd')::numeric AS hrv,
       (payload->>'stress')::numeric AS stress,
       (payload->>'fatigue')::numeric AS fatigue,
       (payload->>'soreness')::numeric AS soreness,
       (payload->>'motivation')::numeric AS motivation,
       (payload->>'weightKg')::numeric AS weight_kg
FROM intervals_icu_wellness
WHERE user_id = :'uid'
  AND entry_date BETWEEN :'from' AND :'to'
ORDER BY entry_date DESC;
```

**Weekly load (last 8 weeks, ISO Mon-start):**

```sql
SELECT date_trunc('week', workout_date)::date AS week_start,
       payload->>'sport' AS sport,
       COUNT(*) AS sessions,
       SUM((payload->>'durationSec')::numeric) / 3600 AS hours,
       SUM((payload->>'trainingLoad')::numeric) AS load
FROM intervals_icu_workouts
WHERE user_id = :'uid'
  AND workout_date >= CURRENT_DATE - INTERVAL '56 days'
GROUP BY 1, 2
ORDER BY 1, 2;
```

**Current form snapshot:** prefer the daily wellness `ctl`/`atl` (what `server/services/insights/fitness.ts` uses). TSB = ctl − atl.

```sql
SELECT entry_date, round((payload->>'ctl')::numeric) ctl, round((payload->>'atl')::numeric) atl,
       payload->>'hrvRmssd' hrv, payload->>'restingHr' rhr,
       round((payload->>'sleepDurationSec')::numeric/3600,1) sleep_h
FROM intervals_icu_wellness
WHERE user_id = :'uid' AND entry_date >= CURRENT_DATE - 7
ORDER BY entry_date;
```

**Plan adherence in window:**

```sql
SELECT ps.scheduled_date, ps.type, ps.title,
       ps.duration_min AS planned_min,
       ps.target,
       sl.completed, sl.skipped, sl.actual_duration_min, sl.rpe, sl.notes,
       rm.status AS recon_status, rm.primary_workout_id
FROM training_plans tp
JOIN plan_sessions ps ON ps.plan_id = tp.id
LEFT JOIN session_logs sl
       ON sl.user_id = tp.user_id
      AND sl.plan_id = tp.id
      AND sl.session_key = ps.session_key
      AND sl.week_number = ps.week_number
LEFT JOIN reconciliation_matches rm
       ON rm.user_id = tp.user_id
      AND rm.plan_id = tp.id
      AND rm.session_key = ps.session_key
WHERE tp.user_id = :'uid' AND tp.status = 'active'
  AND ps.scheduled_date BETWEEN :'from' AND :'to'
ORDER BY ps.scheduled_date;
```

**Profile + metrics + zones:**

```sql
SELECT u.id, u.email, u.name,
       ap.payload AS profile,
       am.payload AS metrics
FROM "user" u
LEFT JOIN athlete_profiles ap ON ap.user_id = u.id
LEFT JOIN athlete_metrics am ON am.user_id = u.id
WHERE u.id = :'uid';
```

**Active plan + phase + A-race countdown:**

```sql
SELECT tp.id, tp.name, tp.start_date, tp.end_date, tp.weeks_count,
       pw.week_number AS current_week, pw.phase, pw.focus, pw.target_load,
       r.name AS race_name, r.distance, r.race_date, pr.priority,
       (r.race_date - CURRENT_DATE) AS days_to_race
FROM training_plans tp
LEFT JOIN plan_weeks pw
       ON pw.plan_id = tp.id
      AND CURRENT_DATE BETWEEN tp.start_date + (pw.week_number - 1) * INTERVAL '7 days'
                          AND tp.start_date + pw.week_number * INTERVAL '7 days' - INTERVAL '1 day'
LEFT JOIN plan_races pr ON pr.plan_id = tp.id
LEFT JOIN races r ON r.id = pr.race_id
WHERE tp.user_id = :'uid' AND tp.status = 'active'
ORDER BY pr.priority NULLS LAST, r.race_date;
```

**Recent testing:**

```sql
SELECT test_type, value, unit, tested_at, notes
FROM testing_history
WHERE user_id = :'uid'
ORDER BY tested_at DESC
LIMIT 10;
```

**Recent weekly check-in:**

```sql
SELECT week_number, sleep, soreness, motivation, comments, checkin_at
FROM weekly_checkins
WHERE user_id = :'uid'
ORDER BY checkin_at DESC
LIMIT 4;
```

**Single-session deep-dive (focus=session:EXTID):**

```sql
SELECT workout_date, sport_type, payload
FROM intervals_icu_workouts
WHERE user_id = :'uid' AND external_id = :'extid';
```

For 1-Hz stream analytics (HR drift / decoupling, in-session zones, splits, NP/IF/VI), use the bundled helper — see **Stream access** below. It pulls full-resolution streams straight from intervals.icu with nothing but the activity id, so it works regardless of login state.

## Stream access

**Don't** call `GET /api/activities/<id>/streams` — that endpoint is auth-gated (`requireAuth`), so a curl with no session returns `401 Unauthorized` even when the dev server is up. That 401 is the usual cause of "couldn't get stream data because of login."

Instead use the bundled helper, which resolves the athlete's intervals.icu credentials from Postgres, decrypts the API key the same way the server does, and calls intervals.icu's public API directly. It needs only the activity `external_id` — no login, no dev server.

```bash
cd /Users/laszlonagy/Dev/triplan
node .claude/skills/analyze-training/get-streams.mjs <external_id> [--user <id|email>] [--raw [N]] [--full] [--power-curve]
```

- It auto-resolves the owning user (and their zones) from `intervals_icu_workouts`. Pass `--user` only if the `external_id` is ambiguous or not yet synced as a workout row.
- Default output is a compact JSON **summary** (context-friendly): `summary` (HR/power/cadence/pace/elevation, incl. NP, IF — bike only — and VI), `movingSec`/`stoppedPct`, `decoupling` (Friel output:HR, first vs second half; positive % = cardiac drift / under-fuelled / heat), `splits` (km, or 5k/10k for long sessions: pace + avg HR + elevation), and `zones` (seconds + % in each HR / power / pace band, from the athlete's stored zones).
- **`decoupling.reliable` — CHECK THIS BEFORE quoting the decoupling number.** It is `false` for structured/interval/drill sessions, pool swims with wall rest, and stop-heavy runs (whenever `stoppedPct ≥ 10`). When `false`, **ignore `decouplingPct` entirely** — the first-vs-second-half EF comparison is meaningless across rest periods, and a big "decoupling %" there is an artifact of the set structure, not fatigue. (Real failure mode: a drills+rest swim reads "16% decoupling" and looks like a fade when nothing faded.) Decoupling is only valid for a *continuous, steady* effort.
- **Elevation: check `summary.elevation.source` before doing anything with gradients.** It should read `fixed_altitude` (intervals.icu's corrected series). If it reads `altitude`, the corrected series was unavailable and a `warning` field is set — that raw barometric channel is noise at segment scale and **invents gradients**. It once turned a flat 400 m track into a "1.6% climb with a 3.9% opening ramp", which produced a confidently wrong grade-adjusted test result. Never grade-adjust paces off a warned series; sanity-check against the activity's `total_elevation_gain` instead.
- **To test "was this a track / loop session?", use GPS geometry, not elevation.** Compare distance covered against the lat/lng bounding-box span (a track session covers many km inside a ~170 m box) and count latitude direction reversals — a 400 m oval gives exactly 2 per lap. Note `--raw` does not emit `latlng`, so this needs a direct `streams.json` fetch.
- **Judging bike steadiness on hilly rides: use `summary.power.vi` (NP/avg), NOT sample-level power CV.** On climbs/descents the 1-second power CV is always high (coasting + forced climbing watts), but that's terrain, not bad pacing. `vi ≈ 1.0` = a smooth, well-paced aerobic ride even when instantaneous watts swing wildly. Don't compute CV and call a hilly ride "surgey" — check VI.
- `--power-curve` adds `powerCurve` = best average power over 1/5/10/20/30/40/60-min windows plus `ftpEstimate20min` (0.95×best-20min). Use it to **estimate/validate FTP from a hard ride or long sustained climb** (e.g. corroborate an intervals.icu auto-FTP): compare best-40–60-min power to the current `ftpWatts`. Don't hand-roll a rolling-power script — this flag does it.
- `--raw [N]` adds aligned arrays (`time, heartrate, power, cadence, velocity, altitude, distance`) downsampled to N points (default 300) for custom analysis; `--full` keeps full resolution. Only use `--raw` when the summary isn't enough (e.g. gradient-segment power) — don't dump raw arrays into the report.
- It never prints the API key and only issues GETs. If it can't connect (`Postgres`/`BETTER_AUTH_SECRET`/`intervals.icu not connected`), it exits non-zero with a one-line reason — fall back to `payload` aggregates and say so.
- `velocity` is m/s; convert pace at the output layer. Run power exists but is *not* bike-FTP-scaled, so the helper omits run IF on purpose.
- **Pool swims: use `swim-sets.mjs` instead** (next section). get-streams' splits and decoupling mean nothing across wall rests.
- Minor: the `date` field is derived from the workout row and can be off by a day vs intervals.icu's local date (UTC slicing) — treat it as approximate; trust the DB `workout_date` you queried with.

## Swim set breakdown

```bash
node .claude/skills/analyze-training/swim-sets.mjs <external_id> [<external_id> ...]
```

This splits a pool swim into reps, using wall rests from the distance stream, and joins the `fit_summary` per-length data. For each rep it prints distance, time, pace/100, the rest after it, 100 m splits with stroke counts, strokes per length (and on length 1), stroke rate and distance per stroke. Pass last week's swim alongside today's for a comparison. Interpretation rules:
- **Garmin strokes are arm cycles.** SR is in cycles/min.
- **Drill mode** lengths have `strokes = 0` and evenly split times, so they're only valid at rep level. Laszlo used drill mode for everything until mid-Oct 2026; since Oct 16 his main sets are in normal mode.
- **Judge pacing on 100 m splits, not single lengths**, which are ±3–8 s noisy from length detection.
- **Length 1** after rest gets a strong push-off, so it costs 1–2 fewer strokes. Don't call it "started hard" unless the whole first 100 m is clearly faster.
- A `⚠ implausibly fast lengths` line means length detection is broken in that file (common in Emma's files). Use rep totals only.
- **Don't use pool HR.** Wrist HR in water is unreliable.
- **CSS from a 400/100 test** = (t400 − t100) / 3 per 100 m. Aerobic sets sit at about CSS + 8–15 s/100. Tests are in memory (`laszlo-css-test-2026-09`, `emma-athlete-data-issues`), so check them before saying "untested".

## Previous-session context

```bash
cd ~/.claude/projects/-Users-laszlonagy-Dev-triplan/ && ls -t *.jsonl | sed -n 2,4p   # 1st is the current session
python3 -c "
import json,sys
for l in open(sys.argv[1]):
    d=json.loads(l)
    if d.get('type') not in ('user','assistant'): continue
    c=d['message'].get('content'); t=c if isinstance(c,str) else ' '.join(x.get('text','') for x in c if isinstance(x,dict) and x.get('type')=='text')
    if t.strip() and not t.startswith('<'): print(f\"--[{d['type']} {d.get('timestamp','')[:16]}] {t[:1500]}\")
" <file>.jsonl | tail -c 9000
```

The mtime can be bumped by app restarts, so check the message timestamps.

## Analyses to produce

### 1. Load & recovery (always include)

- Window load total + daily breakdown.
- Weekly load table for last 8 weeks (sessions / hours / load), split by sport.
- 7-day rolling load vs 28-day rolling: ACR = 7d_sum / (28d_sum / 4). Target 0.8–1.3. Flag <0.8 (detraining), 1.3–1.5 (loading), >1.5 (spike).
- Current CTL / ATL / TSB from latest workout row. TSB classification:
  - `> +15` very fresh / undertrained drift
  - `+5..+15` fresh
  - `-10..+5` neutral
  - `-20..-10` productive strain
  - `< -20` high strain / overreach risk
- Wellness summary (window avg vs 28-day baseline):
  - Sleep: avg hours, count of nights <7h, sleep score trend
  - HRV: 7d avg vs 28d avg — flag drop >8%
  - RHR: 7d avg vs 28d avg — flag rise >5 bpm
  - Subjective: readiness, fatigue, soreness, motivation
- Adherence: planned X / completed Y / skipped Z. Note any back-to-back skipped key sessions.

### 2. Pace & HR trends

Per sport that has ≥3 sessions in the window (else say "insufficient data"):

- **Run**:
  - Average pace at HR Z2 (lower-Z2 to upper-Z2 from `metrics.hrZones`) over the window; compare to 28d baseline. Improving = pace falling at same HR.
  - Threshold pace trend: best sustained pace for sessions where `avgHr >= Z3_low` and `distanceM >= 5000`.
  - Easy-pace check: % of sessions where `avgHr > Z2_high` despite type=easy (overcooking easy).
  - Decoupling proxy: for sessions ≥45 min, compare `avgHr` to `paceSecondsPerKm` ratio across window — rising HR for similar pace = aerobic decay or fatigue.
- **Bike**:
  - NP trend (`weightedAvgPower`), IF (`intensity` or `weightedAvgPower / ftpWatts`), VI (`weightedAvgPower / avgPower`).
  - Weekly kJ ≈ `avgPower × durationSec / 1000` summed.
  - Power at HR Z2.
- **Swim**:
  - Avg pace per 100m (= `paceSecondsPerKm / 10`) vs `cssSecondsPer100m`.
  - Volume in km vs prior weeks.
  - Stroke metrics: `payload.swimStrokesPerLength` / `swolf` per session; per-rep detail via `swim-sets.mjs`.

Format paces as `MM:SS/km` (run/bike) or `MM:SS/100m` (swim). HR as bpm. Power as W.

### 3. Session deep-dive

When `focus=session:<extid>` or the user names a session:

- Header: date, sport, title, duration, distance.
- Targets vs actual: pull `plan_sessions.target` via `reconciliation_matches`. Show planned duration / intensity vs actual.
- Internal load: TSS, IF, NP, HR avg/max, pace, elevation, cadence.
- RPE vs computed load deviation: high RPE + low load = under-fueled / sick / overheated; low RPE + high load = adapting well or pacing improved.
- **Run `get-streams.mjs <external_id>` (see Stream access).** It returns zone-time distribution, km/5k splits, and aerobic decoupling out of the box — read them straight from its JSON. Only fall back to `payload` aggregates (and say so) if the helper exits non-zero.
- Compare to last 3 sessions of the same `sport + sessionType` (planned type if reconciled).

### 4. Sport-specific (triathlon framing)

- Identify the current phase from `plan_weeks.phase`. Frame analyses against phase expectations:
  - `base`: high easy volume, low intensity. Flag too much Z3+ time.
  - `build`: threshold/VO2 work appearing. Flag missing key sessions.
  - `peak`: short hard sessions + tapering volume. Flag persistent low TSB.
  - `taper`: load drop expected 30–50%. Flag if load isn't dropping.
  - `recovery`: low load. Flag if user is still hammering.
- A-race countdown: if `days_to_race ≤ 84`, contextualize ("4 weeks out — expect peak load, then 2-week taper").
- Triathlon balance: weekly hours by sport. Standard tri ratio ~swim 15–20% / bike 50–60% / run 25–30%. Flag big skews.
- Brick sessions: count brick days (same date with bike + run within 2h). Highlight if absent in build/peak.

## Report output

Save to `tmp/analyses/<userShortId>-<YYYYMMDD-HHMM>.md` where `userShortId` is first 8 chars of the user id. Create `tmp/analyses/` if it doesn't exist. Don't put it under `app/` or `server/` — `tmp/` keeps it out of any build.

**The structure below is a menu, not a template.** Pull only the sections that match what the user asked for (see the scope table above). A "how is recovery trending?" report should be one well-supported page, not seven thin sections. Always include the header, athlete one-liner, and TL;DR; everything else is optional.

```markdown
# Training analysis — <name or email>
Window: <from> .. <to>  (N days)
Generated: <ISO timestamp>

## TL;DR
- <Status: e.g. "Productive strain — TSB -14, HRV holding.">
- <Biggest signal: e.g. "Run pace at Z2 dropped 6s/km vs 28d baseline.">
- <One action: e.g. "Cap Wednesday easy run at 145 bpm — last 3 ran 152+.">

## Athlete
- <Age, sex, weight, max HR if known>
- Thresholds: FTP <W> (tested <date>), threshold pace <MM:SS/km> (<date>), CSS <MM:SS/100m> (<date>)
- Active plan: <name>, week <N>/<total>, phase <phase>, A-race <name> in <N> days

## Load & recovery
| Week | Sessions | Hours | Load |
| ---- | -------- | ----- | ---- |
| ...  |   ...    |  ...  | ...  |

- Current CTL / ATL / TSB: <values> — <classification>
- ACR (7d/28d): <value> — <flag>
- Wellness: sleep <Hh Mm avg, N nights <7h>; HRV 7d <val> vs 28d <val> (<delta>%); RHR <val> bpm (<delta>); fatigue/soreness/motivation trend
- Adherence: <planned>/<completed>/<skipped>. Notable misses: <list>

## Pace & HR trends
- **Run**: avg pace at Z2 HR: <MM:SS/km> (Δ vs 28d: <±s>). Threshold pace last 3 sessions: <list>. Easy-day discipline: <%> sessions at/under Z2 cap.
- **Bike**: NP trend: <list>. IF distribution this window: easy <%> / tempo <%> / threshold+ <%>. Weekly kJ: <values>.
- **Swim**: avg pace/100m <MM:SS> vs CSS <MM:SS> (<+/- s>). Volume: <km>.

## Sessions in window
| Date | Sport | Title | Time | Dist | Load | RPE | Note |
| ---- | ----- | ----- | ---- | ---- | ---- | --- | ---- |
| ...  | ...   | ...   | ...  | ...  | ...  | ... | <e.g. "HR Z3 on easy day"> |

## Sport-specific insights
- <Triathlon framing: phase appropriate? swim/bike/run hour split>
- <Anything concerning: e.g. "HR drift > 8% on Sat long ride", "no brick in build phase">

## Recommendations
1. <Concrete action for next 7d>
2. ...
```

Formatting rules:
- Pace: `MM:SS/km` (run/bike) or `MM:SS/100m` (swim). Convert from `paceSecondsPerKm` / `cssSecondsPer100m`.
- Sleep duration: `Hh Mm` from seconds.
- Distance: km with one decimal for run, two for swim, one for bike.
- HR: integer bpm. Power: integer W. Load: integer.
- Don't include raw jsonb in the report — extract specific fields.
- If a section has no signal (e.g. no swim sessions, no plan), state that in one line and drop the section.

## Step-by-step

1. **Parse the prompt** — extract three things:
   - Athlete (id / email / name / "user N"). Ask if missing.
   - Window (any phrasing — see Window section). Ask if missing; don't default.
   - Scope (which analyses are actually being asked for — see scope table). Don't expand beyond what was asked.
2. Confirm Postgres is reachable. If not, `cd /Users/laszlonagy/Dev/triplan && docker compose up -d` and retry.
3. Resolve the athlete; print resolved id + email once for confirmation.
4. Resolve the window to a concrete `:from`/`:to`. Print how it was resolved.
5. **Pull only the data the scope needs.** Don't run every query every time:
   - Recovery question → wellness + latest CTL/ATL/TSB. Skip 8-week load breakdown.
   - Pace question → sessions in window + thresholds. Skip wellness.
   - Adherence question → plan_sessions + session_logs + reconciliation_matches. Skip wellness.
   - Session deep-dive → single-session query + `get-streams.mjs <external_id>` (see Stream access). Skip everything else.
   - "Everything" / "full picture" → run the full set.
   Parallelize independent queries.
6. Compute only the derived stats relevant to scope (ACR, HRV delta, paces-at-HR, etc.). Shell + awk or a throwaway tsx is fine; don't add code to the repo.
7. For stream-level deep-dives, run `node .claude/skills/analyze-training/get-streams.mjs <external_id>` (see Stream access) and read its JSON. Only if it exits non-zero, fall back to payload aggregates and say so.
8. Draft the markdown report — only the sections the user asked for, plus header / athlete one-liner / TL;DR.
9. Save to `tmp/analyses/<userShortId>-<YYYYMMDD-HHMM>.md` (mkdir -p first). Use a short suffix in the filename when scope is narrow (`-recovery`, `-pace`, `-session-<extid>`) so multiple reports for the same athlete stay distinguishable.
10. Reply with: the saved path + the TL;DR (3 bullets). Don't dump the whole report into chat. (In conversational coaching mode, skip steps 8–10 and answer in chat.)

## Limits / things not to do

- **Don't** write to the database. Read-only.
- **Don't** call OpenAI, Resend, or any external API. The skill is local-only.
- **Don't** include `apiKeyEncrypted` or any other secret in the report or in chat.
- **Don't** compute TSS from streams when `payload.trainingLoad` is present — trust intervals.icu's number.
- **Don't** include raw `payload` jsonb in the report. Extract fields.
- **Don't** infer wellness from workouts alone — if the wellness table is empty for the window, say so and skip the recovery deep-dive (it's intervals.icu-synced).
- Stream-level analytics (1-Hz HR drift / decoupling, NP from samples, in-session zone time, splits) come from `get-streams.mjs` (see Stream access), which hits intervals.icu directly — no login or dev server needed. It only fails if Postgres is down, `BETTER_AUTH_SECRET` is missing, or the athlete hasn't connected intervals.icu; in those cases fall back to payload aggregates and note the limitation.
- If `intervals_icu_config.last_sync` is >24h old, surface a "data is stale" warning at the top of the report.
- Non-tri sports (strength, ski, climbing, basketball) count toward load and adherence but are excluded from sport-specific framing.
- All distance in DB is meters; pace in seconds. Convert only at the output layer.
