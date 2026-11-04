# Season Wrapped: implementation plan

Feature wall card: `season-wrapped`. Owner: one Sonnet session in its own worktree.

## Goal

A beautiful, shareable recap of the athlete's 2026: totals, the biggest week, the longest days, PRs, races, the fitness curve as a mountain range, and a short story written by the coach. It ships in December. It's the most visual thing in the app and doubles as an invitation: every shared image is an ad. It has to look **amazing** on a phone first.

## What already exists

- Activities: `userLiveWorkouts(userId)` (`server/utils/workouts.ts`). The normalized `Activity` is in `payload` (sport, movingTimeSec, distance, `elevationGainM` from the device, load, etc.). Garmin-only users are already projected into the same table (`source = 'garmin'`), so no branch is needed.
- Fitness: `loadFitnessSeries` / `buildFitnessSeries` in `server/services/insights/fitness.ts`. Pass `seed: loadColdStartSeed()` for users without anchors, as the CLAUDE.md "Garmin-only" section says.
- Records: `buildRecords(userId)` in `server/services/records/build.ts`, for PRs and when they were set.
- Races: the `races` table (name, distance, race_date, location). Results come from the activity on race day; Zell am See 70.3 on 2026-08-30 is in Laszlo's data.
- Debriefs: `activity_debriefs` (RPE, feel line, coach summary).
- Sport colours, labels and icons: `app/utils/sport.ts`. Colour tokens are in `app/assets/css/main.css`, and dark mode exists.
- Cheap-model call pattern: `server/services/debrief/run.ts` (`cheapModel()`, `isReasoningModel`, `logAiUsage`). Prices are in `server/utils/ai-pricing.ts`.
- The reply checker idea in `server/services/coachAgent/verify.ts` (numbers quoted must exist in the data).
- Public layout: `definePageMeta({ layout: 'public' })` (see `app/pages/legal.vue`).
- Table `season_recaps` (**already created**, migration 0017): `kind` ('year'|'block'), period, `label`, `data` jsonb, `data_version`, `story`, `model`, `cost_usd`, `share_token` (unique), `share_options`, `shared_at`.

Test users: Laszlo `5HVcEhpsxKLS8gabSoKgGnkZvMXSwnAQ` (full 2026, intervals), Emma `1RbFc5rmW626ctuzrRFbZ15Thbh9buex`, Garmin-only `GarminOnlyTest000000000000000001`, and the near-empty `RvuPFeppw1FyeF7Pkmt5F4saNqp0M7bs` ("New Bee").

## Scope v1

### 1. Facts (deterministic, unit tested)

`server/services/wrapped/compute.ts`: `computeWrapped(input) → WrappedData`, a pure function over plain arrays. `server/services/wrapped/load.ts` loads the inputs for a user and year. Shared types go in `shared/schemas/wrapped.ts`. `WrappedData` has (every section optional; leave a section out when there isn't enough data):

- `totals`: hours, km, sessions, active days, elevation (device), and per sport (swim/bike/run/strength/other) hours, km and sessions.
- `biggestWeek`: ISO week start, hours, load, a sport split.
- `longest`: the longest ride, run and swim (distance, time, date, `externalId` for linking).
- `fitness`: weekly CTL points for the year, the start and end CTL, and the peak CTL with its date.
- `prs`: up to 6 records set during the year (from `buildRecords`), with date and value.
- `races`: races in the period with the matched race-day activity time.
- `consistency`: weeks with ≥ 3 sessions; the longest run of such weeks.
- `rhythm`: the favourite training hour bucket (early, morning, lunch, evening, night) and the favourite day of the week.
- `fun`: 2–3 comparisons that are definitely true, e.g. "You swam 182 km, about 5× across the English Channel (33.3 km)", "You climbed 41,200 m, 4.7 Everests (8,849 m)". Use only constants you hardcode with a comment.
- `feel` (from debriefs, optional): the best-rated session ("felt great") with date and title.
- **Never include** HRV, sleep, resting HR, weight, cycle data or notebook content.

Tests in `tests/unit/wrapped.test.ts` cover: a full year, a three-month new user, swim-only, no races, and the Garmin-only shape. Bump `WRAPPED_DATA_VERSION` (stored in `data_version`) whenever the shape changes.

### 2. Story (cheap model)

`server/services/wrapped/story.ts`. Feed **only** `WrappedData` (JSON) to the cheap model. Ask for 120–180 words: second person, warm, specific, no hype words, no medical claims, three short paragraphs ("how it started", "the big middle", "where you are now"). Then check every number in the reply exists in the data (rounded match, as `verify.ts` does). On a miss, retry once with the offending numbers named; on a second miss, use a deterministic template story. Log cost with `logAiUsage` and store `model` and `cost_usd`. If `logAiUsage` has a typed list of feature keys, add `season_wrapped`.

### 3. Service and API

`server/services/wrapped/service.ts`:
- `getOrBuildRecap(userId, year)`: upserts the `season_recaps` row (`kind = 'year'`, period Jan 1–Dec 31, `label = '2026'`).
- Recompute `data` when `data_version` is stale or the row is older than 6 hours **and** not shared. A shared recap is frozen until the athlete presses "Update".
- Generate the story only when `data` changed.

Routes:
- `GET /api/wrapped/[year]`: auth, own recap.
- `POST /api/wrapped/[year]/refresh`: recompute and unfreeze.
- `PUT /api/wrapped/[year]/share`, body `{ enabled, options }`: creates or revokes `share_token` (random, ≥ 20 url-safe chars) and sets `shared_at`.
- `GET /api/wrapped/public/[token]`: **no auth**. Returns only the sections enabled in `share_options` plus the first name, never email or user id. 404 if revoked.

Default `share_options`: everything on except `feel`.

### 4. The page (this is where the effort goes)

Load the `frontend-design` skill before building this.
- `/wrapped` redirects to the current year. `/wrapped/[year]` is the athlete's view; `/wrapped/s/[token]` is the public view (layout `public`, no auth middleware).
- Story format on mobile: full-screen slides, swipe or tap to advance, progress ticks at the top. On desktop: a centred 9:16 card with arrow keys plus a "see all" grid.
- Slides, each skipped when its section is missing:
  1. Intro: "<Name>'s 2026", the year big.
  2. Totals, with numbers counting up.
  3. Sport split, as a stacked bar or donut in sport colours.
  4. The biggest week.
  5. Longest days.
  6. Fitness as a mountain range: the weekly CTL drawn as a filled ridgeline SVG with the peak labelled and races as flags.
  7. PRs.
  8. Races.
  9. Consistency and rhythm.
  10. Fun facts.
  11. The coach's story.
  12. Outro / share.
- Use the app's tokens and `app/utils/sport.ts` colours; it must work in dark mode too. No hard-coded hex in components (the PNG export can read computed CSS variables).
- Motion: subtle, and respect `prefers-reduced-motion`.
- **Share image**: client-side PNG export of any slide and of a summary card, using `html-to-image` (add it as a dependency; this session is the only one allowed to touch `package.json`). Sizes: 1080×1920 (story) and 1080×1080 (square). Check that the fonts are embedded in the PNG. On mobile use `navigator.share({ files })` when available, otherwise download.
- Share panel: a switch for the public link, copy link, and checkboxes for which sections the public page shows.
- Entry points:
  - A link card on `/season` ("Your 2026 Wrapped").
  - On Home, one card shown from 1 December to 31 January, or always when the query `?wrapped=1` is set (for testing). The card is a self-contained component, `app/components/home/WrappedCard.vue`, with a **single insertion line** in `app/pages/index.vue`. Don't touch anything else in `index.vue`; two other sessions also make small edits there.
- Empty state: a user with fewer than 10 activities in the year gets "Your season is just starting", plus whatever totals exist. Never show a broken or blank slide.

## Non-goals (v1)

- Block or month recaps (the schema allows `kind = 'block'`; don't build it).
- Server-side image rendering or OG images. A plain `<meta property="og:title">` on the public page is enough.
- Friends comparisons, which come after Friends v1 lands.

## Rules for this parallel session

Two other sessions are working at the same time (Sunday re-plan, Friends v1), each in its own worktree.

- **Don't generate or edit migrations, and don't edit `server/db/schema/*`.** The table exists. If you need a column, stop and say so in your final report.
- Don't edit `app/components/ui/nav-items.ts`, `server/utils/auth.ts`, `app/middleware/*`, the settings pages, or `CLAUDE.md`. Your only edit in `app/pages/index.vue` is the one-line card insertion.
- You own: `server/services/wrapped/*`, `server/api/wrapped/*`, `shared/schemas/wrapped.ts`, `app/pages/wrapped/*`, `app/components/wrapped/*`, `app/components/home/WrappedCard.vue`, the link on `/season`, and `package.json` / `package-lock.json` (only the `html-to-image` addition).
- Follow CLAUDE.md conventions: activity links use `externalId`, athlete-local dates, colour tokens, and `useAsyncData` hydration.

## Verification (definition of done)

1. `npx vitest run`, `npx nuxt typecheck` (0 `error TS`) and `npx eslint app server shared` (0 errors) are all green.
2. Compute the recap for Laszlo, Emma, Garmin Only and New Bee. Paste a short summary of each `WrappedData` into your final report and sanity-check it against the DB (for example, total 2026 hours with a direct SQL sum).
3. Generate Laszlo's story once (cheap model, cents) and paste it. Confirm the number check passed.
4. UI smoke test (CLAUDE.md "Verifying UI changes", `docs/AUDIT_2026-10.md` §5): build, run, and screenshot several slides at 390px dark and desktop light, the public page logged out, and Home with `?wrapped=1`. Export one PNG of each size and look at it. No console errors, hydration warnings or horizontal overflow.
5. Commit on your branch. Don't push or merge.

## CLAUDE.md notes (fill in at the end)

Write here the 3–5 lines that should go into CLAUDE.md. The main session merges them.

- **Season Wrapped:** `server/services/wrapped/` (`compute.ts` pure facts → `WrappedData` in `shared/schemas/wrapped.ts`, `load.ts`, `story.ts`, `service.ts`); recap rows live in `season_recaps` (`kind='year'`). Bump `WRAPPED_DATA_VERSION` when the shape changes. Lift-assisted ski days and transition laps are excluded from totals (their "elevation" is chairlift). Never add health data (HRV, sleep, weight, cycle) or notebook text to `WrappedData`.
- **Story:** cheap model gets only a readable rendering of `WrappedData` (`storyFacts`); every number in the reply is checked against it (`unsupportedNumbers`), one retry, then a deterministic template. Logged as `season_wrapped`. Under 10 activities there is no AI call, just the template.
- **Sharing:** `PUT /api/wrapped/:year/share` creates/revokes a 24-char `share_token`; a shared recap is frozen until `POST .../refresh` ("Update"). `GET /api/wrapped/public/:token` is unauthenticated and returns only the sections in `share_options` with activity ids and titles stripped (`publicData`). Pages: `/wrapped/:year` (owner), `/wrapped/s/:token` (public, `layout: false`).
- **Slides:** `app/components/wrapped/`. Slides are laid out on a fixed 1080×1920 canvas (`Stage` scales it; a slide must fit 1920 tall) using only CSS-variable tokens and `sport.ts` colours. PNG export (`export.ts`, `html-to-image`) renders `ExportSurface` off-screen at natural size, so the file is pixel-exact in the current theme; add a slide = a `Slide*.vue`, a `Host.vue` branch and a `buildSlides` rule. Home card `home/WrappedCard.vue` shows 1 Dec to 31 Jan or with `?wrapped=1`.
- **Gotcha:** the global onboarding middleware redirects a signed-in, not-onboarded user away from `/wrapped/s/:token` (logged-out viewers are fine); add `/wrapped/s` to its `PUBLIC_PATHS` if that matters.

