# Plan: Garmin-only launch must-haves

Status: plan, 10 Nov 2026. Nothing built yet.

Most launch users will connect Garmin and never intervals.icu. The 10 Nov audit of a
Garmin-only copy of Laszlo's account (`jNY0J4YP4L0OvQOqDXQuW1Z8NKTj1bqN`, see
`docs/GARMIN_EXPORT_IMPORT_PLAN.md`) found three gaps that only Garmin-only athletes
hit:

1. **Workouts can't reach the watch.** Every push goes through the intervals.icu
   calendar (`server/services/sync/workoutPush.ts` → `requireCreds`). A Garmin-only
   athlete sees "Push to intervals.icu" and gets an error.
2. **No aerobic decoupling.** `garminActivityToPayload` sets `decoupling: null`
   (`garmin/normalize.ts:213`). On the same 379 sessions in 2026, intervals.icu gave
   107 a decoupling, our rows gave none. The activity page, durability, the
   efficiency cloud (`shared/efficiency.ts`) and the coach lose it.
3. **Onboarding asks for numbers Garmin already has.** Height, weight, max HR, LTHR,
   FTP and threshold pace are all in the export (and partly in the API), but the
   Profile and Metrics steps start empty. Laszlo typed 171 cm / 73 kg; Garmin has
   173 cm / 75 kg.

Build order: **0 → 2 → 3 → 1.** Item 1 is the largest and depends on Garmin's
approval; 2 and 3 can ship without it. Start 1's pure mapper on day one so only the
client and UI wait for the approval.

---

## 0. Prerequisite: Garmin Connect Developer Program (blocks launch)

The Personal API we use today serves one person's own data only ("not intended for
commercial applications serving multiple end users"). Friends need the business
program: OAuth connect, Health API webhooks, **and the Training API for workout
push** ([Training API](https://developer.garmin.com/gc-developer-program/training-api),
free for approved business developers). Without it, Garmin-only friends get neither
ongoing sync nor push. So the application gates item 1 **and the launch itself**.

- [ ] Apply now, asking for Health API + Training API. Approval timing is unknown.
- [ ] Read the terms for the AI clause before sending friends' Garmin data to OpenAI
      (open since Oct; see the Garmin memory note). If it's restricted, the coach
      needs a different data path for Garmin-only users, which would block launch.
- [ ] Once approved, download the Training API spec from the developer portal and
      check the field names in §1.2 against it. Community examples disagree on the
      target shape, and some report pace targets reaching the watch as "No target".

---

## 1. Send workouts straight to Garmin (Training API)

**Goal:** a Garmin-only athlete taps "Send to watch" on a planned session. The
workout lands in their Garmin Connect calendar on that date with the same steps,
targets, repeats and rests as the session, and syncs to the watch. Edits re-send,
deletes remove it, and the evening watch-check nudge works for them too.
intervals.icu users keep today's relay, unchanged.

### 1.1 Provider choice

One function decides where a user's pushes go:

```ts
// server/services/sync/pushTarget.ts
type PushTarget = 'intervals' | 'garmin' | null
async function pushTargetFor(userId): Promise<PushTarget>
// intervals connected → 'intervals' (keeps parse-echo + relay, no behaviour change)
// else Garmin OAuth token with the Training scope → 'garmin'
// else null (UI hides the action, shows how to connect)
```

Both connected → intervals (decided 10 Nov). Reasons: an athlete who connected
intervals.icu has usually switched on its "Upload planned workouts" relay, so a
direct Garmin push would put every workout on the watch twice. intervals also echoes
its parse back, which feeds the parse-mismatch check, and those athletes plan and
review in the intervals calendar. Add a Settings switch later if people ask for it.

### 1.2 Pure mapper: `shared/workout/garmin.ts`

`toGarminWorkout(doc: WorkoutDoc, sport: WorkoutSport, settings: SportSettings, meta)`
returns the Training API workout JSON. It's pure and tested against the golden
corpus. It works from the **doc** (repeats kept), not the flattened `timeline`.

| Our step (parse/resolve) | Garmin step |
|---|---|
| warmup / cooldown labels, first/last step | `intensity: WARMUP / COOLDOWN` |
| work step | `ACTIVE` (or `INTERVAL` inside a repeat; check the spec) |
| recovery step | `RECOVERY` |
| swim `intensity=rest` | `REST`, time duration (Garmin rest step) |
| `Nx` repeat | repeat step, `repeatType: REPEAT_UNTIL_STEPS_CMPLT`, `repeatValue: N`, children |
| time duration | `durationType: TIME`, seconds |
| distance duration | `DISTANCE`, metres |
| open / lap button | `OPEN` (lap-button press) |
| power target | `POWER`, absolute W lo–hi from `resolveWorkout` maths (`%FTP × ftpWatts`) |
| HR target | `HEART_RATE`, absolute bpm lo–hi |
| pace target | `SPEED` (or `PACE`), m/s lo–hi |
| ramp | band from start to end value (Garmin has no ramp) |
| cadence | secondary target `CADENCE` if the spec allows a second target, else dropped + noted |
| swim pace target | dropped (same rule as today: swim pace doesn't reach the watch) |
| step text / cue | step `description` (trimmed to Garmin's limit) |

- Targets are always **absolute**. Garmin doesn't know our zones, so `%` targets
  resolve with `getWorkoutSettings(userId)` (source `'app'` for Garmin-only users).
  A step whose target can't resolve (no FTP yet) is sent with no target and listed
  in `warnings` for the UI.
- Sports: run → `RUNNING`, bike → `CYCLING` (indoor sessions the same), swim →
  `LAP_SWIMMING` with the session's pool length. Strength / other: no push in v1,
  the same as today (`workoutSportFor` returns null).
- Output: `{ workout, warnings, totals }`. `totals` (time, distance) is checked
  against `resolveWorkout(...).totals` in tests, so a dropped step can't go
  unnoticed.
- Tests (`tests/unit/garmin-workout.test.ts`): every entry of
  `tests/unit/fixtures/intervals-parse.json` maps without throwing, and repeat
  counts and step counts are kept. Golden JSON for 6 real sessions (track 10×1k,
  bike 3×12′ sweet spot with ramp warm-up, swim 25×100 with rests, brick, open-ended
  Z2 ride, run with cadence cue).

### 1.3 Client: `server/services/garmin/training.ts`

- `createWorkout`, `deleteWorkout`, `scheduleWorkout(workoutId, date)`,
  `deleteSchedule`. An update is delete + create (simplest, and avoids stale steps
  on the watch).
- Uses the OAuth token stored by the Starter connect flow (built as part of §0's
  OAuth work; `garmin_config` gets `oauth_*` columns there). Refresh on 401, backoff
  on 429, timeout 10 s.
- Never logs workout bodies with names that could identify the athlete.

### 1.4 Recording: `workout_pushes`

Migration (the **only** migration in this plan; §3 adds its column in the same
file):

```sql
ALTER TABLE workout_pushes ADD COLUMN target text NOT NULL DEFAULT 'intervals';  -- 'intervals' | 'garmin'
ALTER TABLE workout_pushes ADD COLUMN garmin_workout_id text;
ALTER TABLE workout_pushes ADD COLUMN garmin_schedule_id text;
```

- `sendAndRecord` becomes `sendAndRecord(userId, target, session)`. For `'garmin'`:
  map → (delete old if `contentHash` changed) → create → schedule → upsert the row
  with the same `externalId` key (`triplan-{plan}-w{week}-{key}`). `parseDiffs`
  stays `[]` (Garmin echoes nothing to compare); mapper `warnings` go in a new
  `warnings` field of the response, not the table.
- Stale detection (`contentHash`) is unchanged, so "changed since push" works for
  both targets.
- `removePushedEvent` deletes by target (Garmin: schedule + workout). It still never
  throws; the warning text names the right app.
- Every caller keeps going through `sendAndRecord` (CLAUDE.md rule):
  `server/api/sync/intervals-icu/push.post.ts`, `server/api/workouts/[id]/push.post.ts`,
  `weekDraft.acceptWeekDraft` (optional push), shared-session accept. Rename the
  route later; for now the intervals route calls `pushTargetFor` and works for both.

### 1.5 UI

- `plan/SessionCard.vue`: the label follows the target ("Send to Garmin" /
  "Push to intervals.icu"). With target `null` the item is replaced by "Connect
  Garmin to send workouts" → Settings → Data sources. The same goes for the week
  board, `DayDetail.vue` and the workout builder (`pages/workouts/[id].vue`).
- Status chip: "On your Garmin calendar" / "Changed since sent".
- Show `warnings` after a send ("Step 3 had no FTP to resolve: sent without a
  target").
- Get `target` from `/api/onboarding/state` sources (already has `garmin` /
  `intervals`), so no new endpoint.

### 1.6 Nudges

`watchProblems` (`notifications/nudges.ts`) reads only `intervalsIcuConfig`. Switch
it to `pushTargetFor`; "not sent" / "changed" work the same from `workout_pushes`.
The "parse mismatch" reason applies only to intervals.

### 1.7 No fallback

Decided 10 Nov: we plan on getting Training API approval, and pushing workouts is a
launch requirement. No FIT-download fallback will be built. If approval is late, the
launch date moves.

### 1.8 Verify

- Unit: mapper corpus + golden tests; `pushTargetFor` matrix.
- Real: with an approved key, send the 6 golden sessions to Laszlo's Garmin
  account, then check on the Forerunner/Edge: steps, repeat count, targets (pace
  especially), swim rests. Edit one and delete one, and check both on the watch.
- Smoke: a Garmin-only user (`jNY0…`) sees "Send to Garmin". With no Garmin OAuth
  they see the connect prompt, not an error.

**Effort:** mapper + tests 2 d (start now), client + recording 1.5 d, UI + nudges
1 d, device testing 1 d. **~5–6 d**, most of it after approval.

---

## 2. Aerobic decoupling (and IF) for Garmin rows

**Goal:** a Garmin-only session shows the same decoupling as intervals.icu would
(within ±1 point on steady sessions). Readers stay unchanged because the projected
payload carries it.

### 2.1 One decoupling function

Today it's inline in `coachTools/streams.ts` (lines ~246–300: halves of moving
time, Pa:HR for bike with power, else speed:HR, warm-up skip ≥ 50 min,
`reliable` + `why`). Move it to `shared/decoupling.ts`:

```ts
aerobicDecoupling(streams, sport, { structured, isTrainer, elevationMPerKm })
  → { metric, pct, firstHalfEf, secondHalfEf, reliable, why? } | null
```

The coach tools call it as before (no output change; keep `coach-eval` green).

### 2.2 Two numbers, kept apart

- **Payload `decoupling`** must mean what intervals' field means, because
  `shared/efficiency.ts`, durability (`payloadDecoupling`) and the activity page
  read it. intervals computes it over the whole activity, with no warm-up skip and
  no reliability gate. Add a `mode: 'intervals'` to the function that does exactly
  that, then tune on parity (below) before shipping.
- **Coach `decoupling.reliable`** stays our stricter one.

### 2.3 Where it runs

- Garmin load pass (`garmin/sync.ts`, next to `activityBests`): computes
  `computed.decoupling` from the FIT streams it has already loaded (no extra file
  reads). Multisport legs use their sliced streams; device duplicates and the
  multisport parent get null.
- `computed.intensity` for HR-only sessions (swims without pace, strength, other),
  where intervals sends an IF and we send none (135 of 379 sessions). Decided
  10 Nov: ship it even if it doesn't match intervals, because the goal is a complete
  data platform. Definition: HR-reserve fraction at LTHR, the same model HRSS
  already uses. Parity is measured and written down, but it doesn't block shipping.
  Wherever we explain IF (Learn glossary, activity page tooltip), say it's ours for
  HR-only sessions.
- While in the load pass, also fill the other payload fields intervals.icu sends and
  Garmin rows lack (10 Nov audit: `estimatedFtp` on 108 rides), where we can
  compute them from the streams. Each gets its own parity line.
- `garminActivityToPayload`: `decoupling: num(c.decoupling)`.
- Bump a new `DERIVED_VERSION` on `computed` (not `LOAD_ENGINE_VERSION`, since load
  doesn't change). `garmin-sync.ts --recompute-local` replays it offline.

### 2.4 Parity

Extend `server/scripts/load-parity.ts` with a decoupling column: Laszlo's main
account has both (Garmin rows via the Personal API and intervals' value). Target:
median |ours − intervals| ≤ 1.0 pt and 90 % within 3 pts on sessions ≥ 45 min.
Note what's left (pool swims: intervals sends none either).

### 2.5 Verify

Unit tests on synthetic streams (steady → ~0 %, HR drift → +x %, power drop →
+x %). Run parity on Laszlo. `--recompute-local` the Garmin test user, then smoke
the activity page and `/progress` efficiency cloud on it in light/desktop and
dark/390 px.

**Effort:** **1.5–2 d.**

---

## 3. Onboarding pre-filled from Garmin

**Goal:** after connecting Garmin (export or API), the Profile and Metrics steps
open filled in with Garmin's values, each tagged "From Garmin · 31 Oct". The athlete
confirms or edits. Nothing is saved without their tap, and CSS stays empty unless
Garmin's value is believable.

### 3.1 What Garmin gives us

| Field | Export (verified 10 Nov) | API (Personal / Starter) |
|---|---|---|
| height | `userBioMetricProfileData.height` (cm) | user profile (check the Starter spec) |
| weight | `userBioMetricProfileData.weight` (g) → kg | body composition |
| max HR, resting HR | `heartRateZones` `maxHeartRateUsed` / `restingHeartRateUsed` | HR zones (same shape) |
| LTHR | `bioMetrics_latest.lactateThresholdHeartRate` | user metrics (check) |
| threshold pace | `bioMetrics_latest.lactateThresholdSpeed` × 10 m/s → s/km | user metrics (check) |
| FTP (bike) | `powerZones` CYCLING `functionalThresholdPower`, or the latest `garmin_export` history row | power zones (check) |
| CSS | `criticalSwimSpeed` 784, unit unverified (0.784 m/s = 2:08/100 m; Laszlo's real CSS is 1:52) | — |

**CSS:** don't pre-fill it until the unit is confirmed. Even then only show it as a
hint, never as the value. Week 1 keeps its CSS test, as decided earlier.

### 3.2 Store the hints at import / connect time

- Same migration as §1.4: `ALTER TABLE garmin_config ADD COLUMN profile_hints jsonb`.
  The shape is `{ heightCm, weightKg, maxHr, restingHr, lthr, runThresholdSecPerKm,
  ftpWatts, cssSecPer100m?, asOf, source: 'export' | 'api' }`.
- Export: a pure `exportProfileHints(bioLatest, profileData, hrZones, powerZones)` in
  `shared/garminExport.ts`. The browser reads the three small files and posts the
  hints with the records batch. `importProfileHints` writes them (it only fills
  fields, never overwrites an API value that's newer).
- API: the Starter connect/sync fills the same column from the endpoints the spec
  confirms.

### 3.3 Serve and show them

- `server/api/onboarding/state.get.ts` adds `suggestions: { profile, metrics }`
  (only fields the athlete hasn't set). A `server/services/onboarding/suggest.ts`
  merges `profile_hints` with the latest `garmin_export` threshold history row.
- `forms/MetricsForm.vue` and the profile form take an optional `suggested` prop:
  the field is pre-filled, a small "From Garmin · date" tag sits under it, and
  "Clear" sets it back to empty. Tokens only (`--mute` tag), works on 390 px.
- The import keeps processing in the background after the Connect step. Profile and
  Metrics refetch state on mount, so hints that arrive late still show. If nothing
  has arrived yet, a line says "Garmin values appear here once your import finishes".

### 3.4 After the Metrics step saves

- Run `runDetection(userId)` again: the import's first pass ran without stored
  metrics, so its suggestions compare against nothing (the LTHR 159 bug's cousin).
- `recordThresholdChange` already dates the save "today" and leaves older activities
  on the dated Garmin history, so no extra recompute.

### 3.5 Verify

- Unit: `exportProfileHints` on the real export's three files (expect 173 cm, 75 kg,
  max 192, rest 52, LTHR 172, 4:29/km, FTP 230, CSS absent).
- Smoke: a fresh test user + the 7fc38eab export through the browser import in
  Chrome **and Safari** (also closes the import plan's open Safari item). Profile and
  Metrics show the tags, save works, and a re-import doesn't clobber edited values.

**Effort:** **~2 d.**

---

## Sequencing and ownership

| Day | Work |
|---|---|
| now | §0 application + terms check (Laszlo) |
| 1 | §1.2 mapper + corpus tests (no Garmin access needed) |
| 2–3 | §2 decoupling + parity |
| 4–5 | §3 onboarding pre-fill; the single migration (§1.4 + §3.2 columns) lands here, before §1.4 code |
| after approval | §1.3–1.6 client, recording, UI, nudges; §1.8 device test |
| launch − 2 wk | if still unapproved: move the launch date (no fallback, §1.7) |

One agent generates the migration (CLAUDE.md rule). After each item:
`npx vitest run`, `npx nuxt typecheck`, `npx eslint app server shared`, build +
Playwright smoke (light desktop, dark 390 px). `coach-eval.ts --yes` after §2.1
touches the coach tool.

## Decisions (10 Nov 2026)

1. Both intervals.icu and Garmin connected → push through intervals (§1.1).
2. We plan on Training API approval. Push is a launch requirement, with no fallback
   (§1.7).
3. Garmin rows get our own derived numbers (HR-only IF, eFTP…) even where they don't
   match intervals: the aim is a complete data platform (§2.3).
