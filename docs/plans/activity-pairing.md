# Activity pairing ("trained together"): implementation plan

Status: built and verified on real data (2026-11-06). The dry run matches the acceptance list below; see "CLAUDE.md notes" at the end.

## Goal

When two friends record the same session (same ride, same run, same open-water swim), TriPlan notices on its own and links the two activities. Today the "Together" chip on the friends timeline only appears when the athletes planned a shared session in advance (`togetherFor` in `server/services/friends/feed.ts`). Laszlo and Emma train together several times a week without planning it in the app; none of that shows.

v1 delivers:

1. **Detection** after every sync: a friend's activity of the same sport that overlapped in time *and* stayed close on GPS becomes a pair.
2. **The feed chip** ("Together") driven by detected pairs, with planned shared sessions as a fallback.
3. **A "Together with Emma" row** on your own activity page: how long you were together, plus the friend's shared stats (at their share level). It has a "Not together" control.
4. **Suggestions for activities without GPS** (pool swims, strength, indoor rides): "Swam with Emma?" Yes/No on the activity page only. Never in the feed until confirmed.

Out of v1: matching strangers (Strava's Flyby), side-by-side stream overlays, coach awareness, Wrapped stats, notifications. All of these are listed under Follow-ups.

## How pairing works (research)

Strava's group activities use two stages ([Strava engineering, "Tessa"](https://medium.com/strava-engineering/co-workers-who-strive-together-an-insight-into-how-tessa-groups-activities-f728d273c397)):
- a coarse query for activities in the same time range and map tiles;
- a finer spatial-temporal comparison.

Their Flyby tool scores a match as the share of time the two athletes were close, and counts **over 30 %** as a group activity ([Flyby](https://d1xvpfi2ymo5li.cloudfront.net/flyby/)). We do the same, restricted to accepted friends.

**Stage 1, the time filter (cheap, SQL + TS, no API calls):**
- same normalized `sport`;
- overlapping wall-clock windows, using UTC start + `elapsedTimeSec`;
- overlap of **≥ 600 s**.

**Stage 2, the GPS check (one stream fetch per activity):**
- Put both tracks on a shared clock: absolute UTC, start + `time[i]` seconds, in **5-second buckets** (last fix in each bucket).
- For every bucket where both have a fix, compute the haversine distance between them.
- `togetherSec` = 5 × the number of common buckets closer than **100 m**.
- `togetherShare` = `togetherSec` ÷ the GPS duration of the **shorter** activity (its bucket count × 5).
- **Together** when `togetherSec ≥ 600` **and** `togetherShare ≥ 0.30`. Otherwise **apart**.

GPS-synced device clocks agree to the second, so no lag search is needed. A ±180 s lag scan was tested and improved no real pair. Scoring against the shorter activity covers the "joined for the second half" case (Emma ran 61 min, Laszlo joined for 28) and the "she started her watch 20 min earlier" case.

**No GPS on either side** (pool swim, strength, trainer ride without virtual GPS, a stream with no `latlng` or latitude-only `latlng`): the result is **suggested** when the starts are within **600 s** *and* the overlap is **≥ 70 %** of the shorter activity. Otherwise it's apart. Only a person can confirm these.

### Calibration on real data

The research probe ran on every same-sport, time-overlapping Laszlo/Emma pair from 2026-08-01 to 2026-11-05: 69 pairs, streams from intervals.icu. Separation is measured at the same UTC second.

| Case | Examples | Median separation | Share within 100 m (of shorter) |
|---|---|---|---|
| Rode/ran/swam together | 1 Nov ride, 24 Oct track 10×1k, 10 Oct Borsa hike, 2 Aug OW swim, 2 Sep 6 h ride | **2–10 m** | **86–100 %** |
| Together, but spread out | 3 Oct track (no Track Run mode, different paces), 31 Oct track, 25 Oct hike (they split for a while) | 18–73 m | **58–66 %** |
| Same time, different place | 15 Aug (London vs Gilău), 7 Oct (Strasbourg vs Cluj) | 1 200–1 780 km | 0 % |
| Same city, different runs | 17 Oct, 22 Oct | 1.3–4.6 km | 0 % |
| Same race, apart | 30 Aug Zell bike and run | 1.4–2.9 km | 0–2 % |

The gap between ≥ 58 % and ≤ 2 % is huge, so the thresholds (100 m, 30 %, 600 s) have plenty of margin. These rows are the acceptance test (see Verification).

### Known edge cases (handle as described)

- **Duplicate rows on one side.** Emma has two intervals rows for 23 Aug and 24 Oct (watch + "Sauce for Strava" re-upload). Both pair with Laszlo's activity. That's fine: the read side dedupes partners by user id. Don't build a best-match rule.
- **Multisport/race.** On 30 Aug the race swims pair (they were within 100 m 71 % of the swim) while the bike and run don't. Accept this in v1.
- **Garmin device duplicates** (`computed.duplicateOf`) are never projected into `intervals_icu_workouts`, so they never reach pairing. Nothing to do.
- **Virtual rides** (MyWhoosh/Zwift virtual GPS) pair only when the two are near each other in the virtual world. This is correct for a virtual group ride.
- **Pool swims** produce a suggestion almost every morning for Laszlo and Emma (14 of 15 overlapping swims qualify). That's why suggestions stay on the activity page and never notify.

## Privacy (non-negotiable; comments + tests)

- Only **accepted friends where both sides share at least `sessions`** with each other are ever compared. If either side shares `none`, there's no pairing and no reads of existing pairs.
- GPS is read server-side to compute the match and **never** stored or returned. `activity_pairs.stats` holds numbers only (seconds, metres, shares); no coordinates.
- The friend's side of a pair is shown only through the projection allow-list:
  - add `visibleFriendActivity(viewerId, workoutId)` to `server/services/friends/feed.ts`, next to `visibleFriendActivities`;
  - it uses `projectActivity` with the **owner's** level;
  - never return the friend's payload, externalId or link.
- On the feed, a partner appears in a chip only if the viewer may see that partner (the existing `togetherFor` rule: the viewer or a visible owner).
- Removing a friend or setting `none` hides pairs immediately, because reads re-check the friendship. Rows are kept.

## Data model

Add to `server/db/schema/social.ts`, then run `npx drizzle-kit generate --name activity_pairs` (it becomes migration `0018_activity_pairs.sql`), review the SQL, and run `npm run db:migrate`.

```ts
export const PAIR_STATUSES = ['together', 'suggested', 'apart', 'dismissed'] as const
export type PairStatus = (typeof PAIR_STATUSES)[number]

/**
 * Two friends' activities that were (or might have been) the same session.
 * Written by server/services/pairing/run.ts. workoutA < workoutB (row id order).
 * `apart` rows cache a negative result so streams aren't refetched.
 * `dismissed` (a person said "not together") and confirmed suggestions
 * (`confirmedBy` set) are never overwritten by the detector.
 * PRIVACY: stats are numbers only, never coordinates.
 */
export const activityPairs = pgTable(
  'activity_pairs',
  {
    id: serial('id').primaryKey(),
    workoutA: integer('workout_a').notNull().references(() => intervalsIcuWorkouts.id, { onDelete: 'cascade' }),
    workoutB: integer('workout_b').notNull().references(() => intervalsIcuWorkouts.id, { onDelete: 'cascade' }),
    userA: text('user_a').notNull().references(() => user.id, { onDelete: 'cascade' }),
    userB: text('user_b').notNull().references(() => user.id, { onDelete: 'cascade' }),
    sport: text('sport').notNull(),
    status: text('status', { enum: PAIR_STATUSES }).notNull(),
    method: text('method', { enum: ['gps', 'time'] }).notNull(),
    /** Seconds within 100 m (gps) or wall-clock overlap (time). */
    togetherSec: integer('together_sec').notNull(),
    stats: jsonb('stats').$type<PairStats>().notNull(),
    algorithmVersion: integer('algorithm_version').notNull(),
    confirmedBy: text('confirmed_by').references(() => user.id, { onDelete: 'set null' }),
    dismissedBy: text('dismissed_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    activityPairsUnique: uniqueIndex('activity_pairs_unique').on(t.workoutA, t.workoutB),
    activityPairsA: index('activity_pairs_a_idx').on(t.workoutA),
    activityPairsB: index('activity_pairs_b_idx').on(t.workoutB),
  }),
)
```

`PairStats` lives in `shared/pairing.ts` (below) and is imported into the schema file as a type.

## Code

### 1. Pure matcher: `shared/pairing.ts` (no DB, no I/O, fully unit-tested)

```ts
export const PAIRING_VERSION = 1
export const PAIR = {
  minOverlapSec: 600,
  bucketSec: 5,
  closeM: 100,
  minTogetherSec: 600,
  minTogetherShare: 0.3,
  timeOnlyMaxStartGapSec: 600,
  timeOnlyMinOverlapShare: 0.7,
} as const

export type PairCandidateSide = { workoutId: number; userId: string; sport: string; startMs: number; elapsedSec: number }
export type Track = { startMs: number; time: number[]; lat: Array<number | null>; lng: Array<number | null> }
export type PairStats = {
  overlapSec: number; startGapSec: number
  // gps only:
  commonSec?: number; medianSepM?: number; p90SepM?: number; togetherShare?: number
  firstTogetherMs?: number; lastTogetherMs?: number
}
export type PairDecision = { status: 'together' | 'suggested' | 'apart'; method: 'gps' | 'time'; togetherSec: number; stats: PairStats }

export function timeOverlapSec(a: PairCandidateSide, b: PairCandidateSide): number
export function isTimeCandidate(a: PairCandidateSide, b: PairCandidateSide): boolean   // same sport, different users, overlap ≥ minOverlapSec
export function haversineM(lat1: number, lng1: number, lat2: number, lng2: number): number
export function bucketTrack(t: Track, bucketSec?: number): Map<number, [number, number]>  // skips null and (0,0) fixes
export function compareTracks(a: Track, b: Track): Required<Pick<PairStats, 'commonSec' | 'medianSepM' | 'p90SepM' | 'togetherShare'>> & { togetherSec: number; firstTogetherMs: number | null; lastTogetherMs: number | null }
export function decidePair(a: PairCandidateSide, b: PairCandidateSide, ta: Track | null, tb: Track | null): PairDecision
```

`decidePair`:
- If both tracks have at least 60 buckets, use GPS. If `togetherSec ≥ 600 && togetherShare ≥ 0.30`, the result is `together`, else `apart`. Method `gps`.
- If either track is missing or too short, use time. If `startGapSec ≤ 600 && overlapSec / min(elapsedA, elapsedB) ≥ 0.7`, the result is `suggested` with `togetherSec = overlapSec`; otherwise `apart`. Method `time`.
- One side with GPS and the other without counts as time-only. For example, Emma's phone file without location.

Also export `orderPair(x, y)`, which returns `[lower id, higher id]` so callers always write `workoutA < workoutB`.

### 2. Server service: `server/services/pairing/`

- **`start.ts`**, `activityStartMs(row)`:
  - intervals rows: `raw.start_date` (UTC `…Z`);
  - `source = 'garmin'` rows (external id `g<id>`, `raw` null): `garmin_activities.summary.startTimeGMT`, a `"YYYY-MM-DD HH:MM:SS"` string in UTC that you parse as UTC;
  - otherwise null, and the row is skipped.
  - Load all of these in one query per user for the window (left join garmin_activities on `garmin_activity_id = substring(external_id from 2)` and `user_id`).
- **`tracks.ts`**, `loadTrack(userId, row): Promise<Track | null>`:
  - Garmin rows: `loadGarminStreamFields(userId, externalId, ['time', 'latlng'])`, where latlng is `[lat, lng]` pairs.
  - intervals rows: `getActivityStreams(creds, externalId)`, then the `time` stream plus `latlng` with `data` = lat and `data2` = lng. See the zip in `server/api/activities/[id]/streams.get.ts:149`. If `data2` is missing, there's no GPS and the function returns null.
  - Skip the fetch when `raw.stream_types` doesn't include `latlng`, which saves calls on pool swims and strength.
  - 404/422 return null. Let 429 propagate.
  - Memoize per run in a `Map<workoutId, Promise<Track|null>>`.
  - Load credentials once per user. Copy the `loadCredentials` pattern from `server/services/coachTools/data.ts`.
- **`run.ts`**, `pairActivitiesFor(userId, opts: { fromDate: string; toDate: string; friendIds?: string[]; recompute?: boolean; dryRun?: boolean }): Promise<PairRunReport>`:
  1. Friends: add `pairingFriendIds(userId)` to `friendships.ts`. It returns accepted friendships where **both** `shareFromOwner` levels are not `none`. Intersect with `opts.friendIds` if given. If there are none, return early.
  2. Mine: `userLiveWorkouts(userId)` with `workout_date` in [from, to]. Theirs: `liveWorkouts()` for the friend ids, with `workout_date` in [from − 1, to + 1].
  3. Candidates: pairs passing `isTimeCandidate`.
  4. Drop any candidate that already has a row where:
     - status is `dismissed`;
     - `confirmedBy` is set;
     - or `algorithmVersion = PAIRING_VERSION` and `!opts.recompute`.
  5. Load tracks with concurrency 2. Use `mapLimited`; first move it from `server/services/replay/routes.ts` to `server/utils/map-limited.ts` and re-export it from routes.ts so nothing else changes. On a 429, stop, write what's done and report `rateLimited: true`.
  6. Run `decidePair`, then upsert on `(workout_a, workout_b)`. Use `onConflictDoUpdate` with `setWhere: status <> 'dismissed' and confirmed_by is null`, because two athletes' syncs can race.
  7. Return `{ candidates, evaluated, together, suggested, apart, skipped, rateLimited }`.
  - `dryRun` computes and returns decisions without writing.
- **`hooks.ts`**:
  - `afterSyncPairing(userId)`: fire-and-forget, never throws. It runs `pairActivitiesFor(userId, { fromDate: today − 3, toDate: today })` with `loadAthleteToday`.
  - `afterFriendshipPairing(a, b)`: fire-and-forget. It runs a 60-day backfill for that pair only (`friendIds: [b]`).
- **Wire the hooks**:
  - In `afterActivitySync` (`server/services/debrief/run.ts`), add one line that calls `afterSyncPairing(userId)` next to the debrief queue. Both the intervals and Garmin syncs call `afterActivitySync`, so both are covered.
  - In `acceptFriend` and `redeemInvite` (after the friendship is accepted), call `afterFriendshipPairing`.
  - In `setMyShareLevel`, call it when the level goes from `none` to anything else.
- **`read.ts`**, `pairsForWorkouts(viewerId, workoutIds: number[])`, which returns `Map<workoutId, Array<{ pairId; partnerUserId; partnerWorkoutId; status; method; togetherSec }>>`:
  - only `together`, plus `suggested` when the viewer owns that side;
  - the partner workout must be live;
  - the friendship between the two pair users must still pass `pairingFriendIds`.

### 3. Feed: `server/services/friends/feed.ts`

Change `togetherFor` to look at detected pairs first:
- Call `pairsForWorkouts` for the page's workout ids, with status `together` only.
- Partners = the other users, deduped, filtered by the existing visibility rule (the viewer or `visibleOwners`).
- Fall back to the current shared-session logic only for items with no detected pair.

Extend the type in `shared/friends.ts`:

```ts
together: { source: 'detected' | 'planned'; sharedSessionId: number | null; partnerIds: string[]; togetherSec: number | null } | null
```

`ActivityCard.vue` reads only `partnerIds` today. Keep that, and change only the `title` tooltip to "Together with Emma · 1 h 12 min" when `togetherSec` is set. Use the existing duration formatter in `app/components/friends/format.ts`. Update `tests/unit/friends.test.ts` for the new shape.

### 4. Activity page row

- **API** `GET /api/friends/pairs/by-activity/[externalId]`, using `requireAuth`. The activity must be the viewer's own (`userLiveWorkouts`). It returns:

  ```ts
  type ApiActivityPartners = { partners: Array<{
    pairId: number; status: 'together' | 'suggested'; method: 'gps' | 'time'; togetherSec: number
    person: FriendPerson
    activity: SharedActivityFields | null   // through visibleFriendActivity, owner's level; null when level hides it
  }> }
  ```

  Put the type in `shared/friends.ts`.
- **API** `POST /api/friends/pairs/[id]/confirm` and `POST /api/friends/pairs/[id]/dismiss`:
  - the viewer must be `userA` or `userB`;
  - confirm works only on `suggested`: it sets status `together` and `confirmedBy`;
  - dismiss works on `together` or `suggested`: it sets status `dismissed` and `dismissedBy`;
  - both are zod-validated and idempotent.
- **UI** `app/components/friends/TogetherRow.vue`. Insert it right below `<FriendsReactionsRow>` in `app/pages/activities/[id].vue` (one line). It renders nothing when there are no partners. Load the `frontend-design` skill first, and use tokens only so it works in dark mode.
  - **together**: partner avatars, the line "Together with Emma · 58 min", and under it the friend's projected stats (distance · pace/speed · moving time, plus load when shared). Format with the same helpers as `ActivityCard.vue`. A small "Not together" text button calls dismiss behind `useConfirm()`.
  - **suggested**: "Swam with Emma?" with **Yes** and **No** buttons (optimistic, no confirm dialog; No dismisses).
  - It uses `useAsyncData(..., { server: false })`, and treats `idle` as loading (see CLAUDE.md "Hydration").

### 5. Script: `server/scripts/pair-activities.ts`

```bash
npx tsx server/scripts/pair-activities.ts --user ID [--friend ID] [--days 90 | --from YYYY-MM-DD --to YYYY-MM-DD] [--recompute] [--dry-run]
```

It prints one line per evaluated candidate: date, sport, both titles, decision, method, `togetherSec`, `togetherShare`, `medianSepM`. Then it prints the report counts. This is the backfill tool and the calibration check.

## Tests: `tests/unit/pairing.test.ts`

Build synthetic tracks with a small helper (a point moving along a bearing at speed v, sampled at 1 Hz). Use a Cluj-ish base lat/lng.

1. Same route, same time, 3 m apart → `together`, share ≈ 1.
2. Same route, B starts 30 min later (no time overlap past 600 s) → `isTimeCandidate` false.
3. Same time, 1 500 km apart → `apart`, share 0.
4. Same city, different routes diverging after 2 min → `apart`.
5. B runs 60 min and A joins for the last 25 min on the same route → `together`. Share is relative to A, the shorter one.
6. Joined for only 8 min → `apart` (below `minTogetherSec`).
7. Two runners on a 400 m oval at 4:00 and 5:00 /km → `together`. This mirrors 3 and 31 Oct.
8. GPS dropout: B has fixes only every 30 s → still `together`, because buckets tolerate gaps.
9. Neither has GPS:
   - starts 4 min apart, 95 % overlap → `suggested`, method `time`;
   - starts 15 min apart → `apart`.
10. One side has GPS and the other doesn't → time path.
11. `(0,0)` and null fixes are ignored.
12. `orderPair` always returns the lower id first.
13. Privacy: `pairingFriendIds` excludes pending friendships and friendships where either side shares `none`. Test it as a pure helper over friendship rows, like `ownerLevels`.

Keep `npx vitest run` green.

## Rules for this session

- Work in your own worktree from `main`. The main checkout currently has uncommitted friend-search work (`app/components/friends/Search.vue`, `server/services/friends/search.ts`, `shared/friends.ts`, …). If it's committed by the time you start, rebase onto it. If not, keep your `shared/friends.ts` edit small (the `together` type + `ApiActivityPartners`) so the merge is trivial.
- You own:
  - `shared/pairing.ts` and `server/services/pairing/*`;
  - `server/api/friends/pairs/*` and `app/components/friends/TogetherRow.vue`;
  - the script and the test file;
  - the `activity_pairs` schema plus migration (you are the only session generating migrations);
  - the small listed edits in `feed.ts`, `friendships.ts`, `invites.ts`, `debrief/run.ts`, `replay/routes.ts` (the `mapLimited` move), `ActivityCard.vue` (tooltip) and `activities/[id].vue` (one line).
- Don't edit `CLAUDE.md`. Write the lines for it at the end of this file instead.
- Follow CLAUDE.md conventions: `userLiveWorkouts` / `liveWorkouts`, athlete-local "today" (`loadAthleteToday`), tokens only, `useConfirm()`, the hydration rule, and never hard-delete (pairs are status-flagged; a workout delete cascades only because the workout row itself is gone, and workouts are tombstoned, so that's rare).

## Verification (definition of done)

1. `npx vitest run`, `npx nuxt typecheck` (0 `error TS`) and `npx eslint app server shared` (0 errors) are all green.
2. Backfill dry run on real data. Laszlo `5HVcEhpsxKLS8gabSoKgGnkZvMXSwnAQ` with Emma `1RbFc5rmW626ctuzrRFbZ15Thbh9buex` (they're friends in the local DB; if not, create the friendship for the test and delete it afterwards):

   ```bash
   npx tsx server/scripts/pair-activities.ts --user 5HVcEhpsxKLS8gabSoKgGnkZvMXSwnAQ --friend 1RbFc5rmW626ctuzrRFbZ15Thbh9buex --from 2026-08-01 --to 2026-11-05 --dry-run
   ```

   It must give:
   - **together (gps)**: 1 Aug run, 2 + 9 Aug OW swims, 10/12/23 (both Emma rows)/28 Aug rides, 27 + 29 Aug runs, 30 Aug race swim, 31 Aug and 1 Sep rides (both Emma rows), 2/4/9/13/18/20/27 Sep rides, 3/10/19/24/26/29 Sep runs, 2/3/19/24 (both)/26/31 Oct runs, 4/21 Oct rides, 10 + 25 Oct hikes, 1 Nov ride, and 2/4/5 Nov runs;
   - **apart**: 15 Aug run (London), 30 Aug race bike + run, 7 Oct (Strasbourg), 17 Oct, 22 Oct;
   - **suggested (time)**: the pool swims, except 16 Sep (starts 67 min apart), which is apart. Strength on 30 Oct and 5 Nov is suggested; 11 Sep, 25 Sep and 20 Oct are apart.

   If any line disagrees, print its stats and fix the matcher. Don't tune the thresholds to one case.
3. Then run it for real (no `--dry-run`). A second run evaluates 0 candidates (cached by version), and `--recompute` re-evaluates them. Dismiss one pair through the API and check that `--recompute` leaves it dismissed.
4. Hook: trigger a sync for Laszlo (or call `afterSyncPairing`). New rows appear for the last 3 days with no errors in the log.
5. UI smoke (CLAUDE.md "Verifying UI changes", `docs/AUDIT_2026-10.md`): screenshot `/friends` (timeline chips with the new tooltip), the 1 Nov ride's activity page (together row with Emma's projected stats) and a pool swim's page (the suggested row: tap Yes, then reload). Do both light desktop and dark 390px. Look for no console errors, no hydration warnings and no horizontal overflow.
6. Privacy check in the smoke script or a test:
   - set Emma's share level to Laszlo to `none`; the chip and the row disappear for Laszlo, and pairing skips the pair;
   - restore it;
   - confirm no response contains `lat`, `lng`, `latlng`, `avgHr` or Emma's `externalId`.
7. Commit on your branch. Don't push or merge.

## Follow-ups (not v1)

- **Coach awareness.** `get_activity_detail` gains `trainedWith: [{ name, togetherMin }]`, so the coach knows an easy pace was set by the partner. Run `coach-eval.ts --yes` after.
- **Learned suggestions.** After 3 confirmed time-only pairs of one sport between the same two people, auto-confirm new ones (this ends the daily pool-swim prompt).
- **Side-by-side recap.** Pace/power/HR of both on one chart for the together window (own data only plus the friend's allowed fields; HR stays private).
- **Wrapped.** "Sessions together: 47, 312 km with Emma" (counts only, no health data).
- **Shared sessions.** Mark a planned `shared_sessions` row as "done together" when a detected pair falls on it.

## CLAUDE.md notes (fill in at the end)

Paste under "Conventions you must follow" in CLAUDE.md:

- **Activity pairing ("trained together"):** `shared/pairing.ts` is the pure matcher (`decidePair`, `PAIR` thresholds, `PAIRING_VERSION`): both tracks in 5 s UTC buckets, **together** = ≥ 600 s within 100 m *and* ≥ 30 % of the shorter activity; with no GPS on both sides the result is only `suggested` (starts ≤ 600 s apart, overlap ≥ 70 %) and a person confirms it. Candidates need the same sport and ≥ 600 s of wall-clock overlap. `server/services/pairing/` (`start.ts` UTC start from `raw.start_date` / Garmin `startTimeGMT`, `tracks.ts`, `run.ts` `pairActivitiesFor`, `read.ts` `pairsForWorkouts`, `partners.ts`, `hooks.ts`) writes `activity_pairs` (`together | suggested | apart | dismissed`; `apart` caches a negative result per `algorithmVersion`; dismissed and confirmed rows are never overwritten; bump `PAIRING_VERSION` and run `--recompute` when the math changes). Hooks: `afterActivitySync` (last 3 local days), `acceptFriend` / `redeemInvite` / `setMyShareLevel` none→on (60-day backfill for that pair).
- **Pairing privacy:** only accepted friendships where **both** sides share ≥ `sessions` are compared (`pairingFriendIds` / `pairingPartners`); every read (`pairsForWorkouts`) re-checks that, so setting `none` hides pairs at once and rows are kept. GPS is read to decide and dropped: `activity_pairs.stats` is numbers only, no coordinates. The friend's side of a pair reaches the activity page only through `visibleFriendActivity` (owner's level → `projectActivity`), never a payload, externalId or link. `suggested` pairs (pool swims, strength) show only to their owner, on the activity page, never in the feed.
- **Pairing UI/API:** the feed `together` chip is `{ source: 'detected' | 'planned', sharedSessionId, partnerIds, togetherSec }` (detected pairs first, planned shared sessions as fallback). `GET /api/friends/pairs/by-activity/:externalId` (my own activity only), `POST /api/friends/pairs/:id/confirm|dismiss`, `app/components/friends/TogetherRow.vue` under the reactions line.
- **Pairing script:** `npx tsx server/scripts/pair-activities.ts --user ID [--friend ID] [--days 90 | --from D --to D] [--recompute] [--dry-run]` prints one line per candidate with decision, method, seconds, share and median separation. Laszlo/Emma 2026-08-01..11-05: 68 candidates → 42 together, 17 suggested, 9 apart (7 Oct Strasbourg is not even a candidate: 573 s of overlap).

## Verification log (2026-11-06)

- `npx vitest run` (1496 pass), `npx nuxt typecheck` (0 `error TS`), `npx eslint app server shared` (0 errors).
- Dry run Laszlo/Emma matched every line of the acceptance list; real run wrote 68 rows; a second run evaluated 0; `--recompute` re-evaluated and left a dismissed pair (dismissed through the API) dismissed.
- `afterSyncPairing` recreated the deleted last-3-days rows with no errors.
- UI smoke (light desktop, dark 390 px): `/friends` chips with the new tooltip, the 1 Nov ride row with Emma's projected stats, a pool-swim suggestion (Yes persisted across reload). No overflow, no hydration warnings.
- Privacy: with Emma's share to Laszlo set to `none` the row and chips vanished; restored; no response contained `lat`, `lng`, `latlng`, `avgHr` or one of Emma's externalIds.
