# TriPlan v3 — Migration & Build Spec

**Status:** Implementation in progress — Phases 0, 1, 2, 3, 4, 5, 6 shipped. Phase 7 (polish & production) is next.
**Product name:** TriPlan (locked)
**New repo:** `/Users/laszlonagy/Dev/triplan/` ← you are here
**Reference repo (old v2, read-only):** `/Users/laszlonagy/Dev/triathlon-plan/new-design/`

---

## Reference: Where to find logic in the old repo

| What | Old location | Status |
|---|---|---|
| intervals.icu client | `server/intervals-icu.js` | ported → `server/services/sync/intervalsIcu.ts` |
| Reconciliation engine | `server/reconciliation.js` | ported → `server/services/reconcile/engine.ts` (Phase 6) |
| AI coach prompt | `server/ai-coach.js` | rebuilt → `server/services/coach/` (Phase 5) |
| Policy engine | `server/plan-policy-engine.js` | rebuilt → `server/services/coach/policy.ts` (Phase 5) |
| Plan personalization | `server/plan-personalization.js` | superseded by AI generation (Phase 2) |
| Training plan JSON | `data/training-data.json` | replaced by AI generation → `server/services/plan/generator.ts` |
| Old frontend pages | `public/*.html` | replaced by Nuxt pages |

---

## How to continue this work in a fresh chat

Start the next session with something like:

> "Continue TriPlan v3 implementation. Read `MIGRATION_SPEC.md` for full context. Current repo is at `/Users/laszlonagy/Dev/triplan/`. Reference (old logic) is at `/Users/laszlonagy/Dev/triathlon-plan/new-design/`. Design direction is **Mockup A (Performance Pro)** — see `mockups/a-performance-pro.html` in the old repo."

Key context the next chat needs:
- All locked decisions in this doc are final unless explicitly revisited
- The old repo is **read-only reference** — do not modify it
- Phase 0, 1, 2, 3, 4 are shipped. Phase 5 (AI coach) is the next major phase.
- The `new-design` branch of the old repo is where active work lived

---

## Locked Product Decisions

- **Single active plan per user**, can target **up to 3 races** with A/B/C priorities
- **Flexible plan lengths** (8 / 12 / 16 / 20 / 24 / 32+ weeks depending on goal race distance)
- **No subscription tiers yet** — single product with usage rate limits
- **Rate-limited by default** for AI coach + AI plan generation; **admin role bypasses limits**
- **UI is a primary selling point** — custom branding from day one, not default Nuxt UI styling
- **Fresh repo** (`triplan/`), no migration of existing v2 user data
- **Units:** metric default, per-user toggle (`users.preferred_units`)
- **Timezones:** UTC in DB, IANA tz per user, display in local time
- **Email provider:** Resend (free tier: 3K/month)
- **Admin model:** `users.role` ('user' | 'admin'); admins bypass rate limits; set via DB
- **Plan regeneration:** zone recompute on FTP/CSS/threshold pace changes; plan itself is not regenerated automatically
- **Notifications, data export, account deletion:** Phase 7 (launch requirements), not before

## Locked Design Direction

**Mockup A — Performance Pro** (see `mockups/a-performance-pro.html` in old repo).

### Type system
- **Display:** `Anybody` (variable, `'wdth' 90`, weights 600–800 for big numbers and headers)
- **Body:** `Sora` (300–700)
- **Numerics / labels:** `JetBrains Mono` (tabular numerals enabled with `'tnum' 1`)

### Color tokens
```
--bg:          #F6F4EE   (cream paper)
--card:        #FFFFFF
--ink:         #0A0A0A   (primary text, headers)
--ink-2:       #2A2A2A
--mute:        #6A675F   (secondary text)
--mute-2:      #9B988F   (tertiary, captions)
--line:        #E5E1D6   (borders, dividers)
--accent:      #FF3D2E   (electric coral — single brand color)
--accent-soft: #FFE7E4
--green:       #1F6A3D   (status: on target / fresh / positive)
--warn:        #B85C00   (status: under target / caution)
```

### Pattern library (locked from mockup)
- Cards: `border-radius: 22px` for hero, `16px` for tight cards
- Subtle film grain overlay (`radial-gradient` dot pattern, `mix-blend-mode: multiply`)
- Status strip on dark ink background with pulsing accent dot
- Bottom nav (mobile) is dark ink with one accent-filled active pill
- Section headers in display font, supporting labels in mono uppercase with 0.16–0.18em letter-spacing
- SVG charts inline (no chart library yet); area gradients from accent to transparent

### Desktop adaptation
Mobile mockup stays as-is for `< 768px`. At `≥ 768px`:
- **Sidebar nav replaces bottom nav** — fixed left rail, ~80px collapsed / ~240px expanded
- **Main column** keeps same vertical reading order at `max-width: 480px`, centered, or widens to two-column layout
- Charts get more horizontal room and can show denser data

---

## 1. Executive Summary

Rebuilding the triathlon planning app in a clean codebase to fix three structural problems:

1. **The 6,863-line `server/index.js` monolith** in the old repo is unmaintainable.
2. **The training plan is a hardcoded JSON file** for one user, not a true per-user AI-generated plan.
3. **The vanilla HTML/JS frontend** makes building polished, mobile-first UI slow.

We salvage what's valuable (DB schema, reconciliation engine, intervals.icu client, AI coach prompt & action schema, policy engine), discard what isn't, and rebuild around a modern, typed, single-repo Nuxt 3 stack.

---

## 2. Tech Stack (locked)

| Layer | Choice |
|---|---|
| Framework | **Nuxt 3** (Vue 3, full-stack with Nitro server) |
| Language | **TypeScript** end-to-end |
| UI | **Nuxt UI** (Tailwind-based, free) + custom components |
| ORM | **Drizzle** |
| Database | **PostgreSQL** |
| Auth | **better-auth** (self-hosted, sessions in Postgres) |
| AI — chat & analysis | OpenAI `gpt-4o-mini` |
| AI — plan generation | OpenAI `gpt-4o` |
| Fitness sync | intervals.icu (Strava as future option) |
| Background jobs | Nitro scheduled tasks (Postgres-tracked, no Redis) |
| Validation | **Zod** (shared types between API and UI) |
| Testing | **Vitest** + **Playwright** (E2E for critical flows) |
| Deployment | TBD (Hetzner / Railway / Fly — decide pre-launch) |
| Error monitoring | Sentry (free tier) |

---

## 3. Architecture Overview

```
triplan/
├─ app/                       # Vue components, pages, layouts
│  ├─ pages/
│  │  ├─ index.vue            # Dashboard
│  │  ├─ login.vue / register.vue
│  │  ├─ onboarding/
│  │  ├─ calendar.vue
│  │  ├─ activities/[id].vue  # Workout detail
│  │  ├─ health.vue
│  │  ├─ stats.vue
│  │  ├─ races.vue
│  │  └─ settings/
│  ├─ components/
│  ├─ composables/            # useAuth, useApi, useFormat
│  └─ layouts/
├─ server/
│  ├─ api/                    # Nitro API routes
│  ├─ services/               # Domain logic
│  │  ├─ sync/                # intervals.icu sync (ported from old repo)
│  │  └─ ...
│  └─ db/                     # Drizzle schema + migrations
├─ shared/                    # Types/zod schemas (client + server)
└─ tests/
```

---

## 4. Domain Model

Key tables (see `server/db/schema/` for current implementation):

- **`users`** — id, email, role ('user'|'admin'), preferred_units, timezone
- **`athlete_profiles`** — JSONB payload
- **`athlete_metrics`** — JSONB payload (FTP, CSS, threshold pace, HR zones)
- **`races`** — per-user race calendar
- **`training_plans`** — active plan per user (Phase 2)
- **`intervals_icu_config`** — encrypted credentials per user
- **`intervals_icu_workouts`** — synced activities (payload = normalized Activity)
- **`intervals_icu_wellness`** — synced wellness (payload = normalized Wellness)
- **`sync_jobs`** — sync run log

---

## 5. Phased Implementation Plan

### Phase 0 — Foundation ✅ SHIPPED
Nuxt 3 + TypeScript + Tailwind, design tokens, better-auth, Drizzle, Docker Compose, layout shell.

### Phase 1 — Athlete profile & onboarding ✅ SHIPPED
Onboarding wizard, race calendar CRUD, athlete profile + metrics edit, training zones.

### Phase 2 — AI plan generation ✅ SHIPPED
Two-pass plan generator at `server/services/plan/generator.ts`:
1. **Outline pass** (`gpt-4o`) — phase + weekly hours + focus for every week from start through the final race date.
2. **Sessions pass** (`gpt-4o-mini`) — day-by-day workouts, called per consecutive phase block (≤4 weeks per call) to keep prompts tight.

Inputs: race selection with A/B/C priorities, start date (snapped to Monday), weekly hours target, training days, preferred long-ride / long-run / rest days, periodization model, free-text focus prompt.

Output: validated by strict Zod schemas (`shared/schemas/plan.ts`), persisted across `training_plans` + `plan_races` + `plan_weeks` + `plan_sessions` in a single transaction. Existing active plan is archived before insert.

API: `POST /api/plan/generate`, `GET /api/plan/active`, `DELETE /api/plan/active`. UI: `/plan` page with generator form (empty state), summary, race anchors, phase timeline, expandable week list with session cards.

### Phase 3 — intervals.icu sync ✅ SHIPPED (with follow-up fixes in progress)
TypeScript sync service, connect/disconnect UI, manual sync + scheduled task, wellness data, stats/health pages.

**Known Phase 3 issues (being fixed):**
- GAP (grade-adjusted pace) stored wrong unit — fix in `normalize.ts`
- TSB missing from form curve when intervals.icu doesn't return `icu_tsb` — compute as CTL - ATL
- Calendar cells too plain — visual improvements needed
- Workout detail page needs effort chart and better layout
- Health page needs computed readiness (HRV+RHR+sleep algorithm) since intervals.icu readiness not always available
- Sync window: add 1yr/3yr historical backfill option

### Phase 4 — Workout completion & weekly check-ins ✅ SHIPPED
Per-session completion logs (`session_logs`), weekly check-ins (`weekly_checkins`), and full add/edit/delete for custom workouts. Quick mark-done from the session card, expanded log dialog for actual duration + RPE + notes, weekly check-in dialog (sleep / soreness / motivation 1–10 + free-text comments), and a custom-session dialog that edits planned sessions via `custom_workouts` overrides or inserts new `plan_sessions` rows with `source = 'custom'`. The `/api/plan/active` endpoint applies overrides before responding so the UI never sees the stale AI payload after edits.

APIs:
- `PUT /api/plan/sessions/[id]/log` / `DELETE` — upsert/clear completion
- `PUT /api/plan/checkins/[weekNumber]` — upsert weekly check-in
- `POST /api/plan/sessions/custom` — add a custom session
- `PUT /api/plan/sessions/[id]/override` / `DELETE` — apply / clear AI override
- `DELETE /api/plan/sessions/[id]` — remove a custom-added session (refuses for `source='plan'`)

Calendar integration (planned sessions overlay on `/calendar`) is intentionally deferred — Phase 4 keeps the plan UI on `/plan`.

### Phase 5 — AI coach ✅ SHIPPED
Persistent multi-thread chat with always-preview, per-action revert, and a
dynamic policy engine. Built from scratch rather than ported — v2's free-tier
model roulette, hardcoded race-week list, and auto-apply behavior were the
root causes of its perceived flakiness.

**Engine** (`server/services/coach/`):
- `context.ts` reads the active plan slice (weeks + sessions with merged
  overrides + schedule moves), athlete profile/metrics, last 14d of session
  logs and synced workouts, weekly check-ins, and dynamic race weeks computed
  from `plan_races` + `plan.startDate`.
- `openai.ts` calls OpenAI directly (`gpt-4o-mini` primary, `gpt-4o`
  escalation) with JSON mode + Zod validation + one retry on validation
  failure — same robustness pattern as the Phase 2 plan generator.
- `policy.ts` evaluates the action batch against phase-aware load caps (base
  18% / build·peak 12% / taper·recovery 8% / race 0%), per-sport duration
  caps, race-week protections, high-intensity stacking, and long-run / long-
  bike caps relative to baseline.
- `apply.ts` mutates `plan_sessions` / `custom_workouts` /
  `session_schedule_overrides` directly with per-action before/after
  snapshots stored on `coach_actions` for deterministic revert. Brick
  consistency (`durationMin = bike + run`) is enforced here, not at the
  model layer.

**APIs**:
- `GET /api/coach/threads` / `POST` — list / create threads.
- `GET /api/coach/threads/[id]` / `DELETE` — full thread (messages + actions).
- `POST /api/coach/threads/[id]/messages` — send → AI → policy → previewed
  actions (never auto-applied).
- `POST /api/coach/actions/[id]/apply` / `revert` / `dismiss` — user-initiated
  state transitions with snapshot capture.
- `GET /api/coach/rate-limit` — current daily window status.

**Schema additions** (migration `0002_dashing_dazzler.sql`):
- `coach_actions.status` (`pending|applied|reverted|rejected|failed`)
- `coach_actions.risk_level` (`low|medium|high`)
- `coach_actions.policy_evaluation` jsonb
- `coach_actions.applied_change` jsonb
- new `(thread_id, created_at)` index on `coach_actions`

**UI** (`app/pages/coach.vue` + `app/components/coach/*`):
- `/coach` page — thread sidebar (desktop rail / mobile drawer) + chat
  transcript + composer.
- `CoachContextStrip` always-on grounding (week, phase, sessions done, next
  race countdown).
- `ActionCard` renders each proposed change with policy verdict
  (SAFE / REVIEW / BLOCKED), before/after `SessionDiff`, violations, and
  Apply / Dismiss / Undo affordances.
- `EmptyState` curated prompt grid for first-time users.
- Coach added to nav (`app/components/ui/nav-items.ts`).

**Active plan endpoint** (`server/api/plan/active.get.ts`) extended to merge
`session_schedule_overrides` so the coach's `move_session` actions show up in
`/plan` without a separate read path.

**Rate limiting**: shared helper `server/utils/rate-limit.ts` with admin
bypass. Default coach limit: 30 messages / day.

**Tests**: 27 unit tests across `coachPolicy.test.ts`, `coachSchema.test.ts`,
`coachApply.test.ts` covering load caps by phase, race-week protection,
intensity stacking, plan-source delete refusal, cross-week-move refusal,
preview generation, brick recomputation, and schema discriminated-union
guarantees.

### Phase 6 — Stats & insights ✅ SHIPPED
Training-load chart already shipped in Phase 3; Phase 6 adds:

- **Reconciliation engine** ported to TypeScript at
  `server/services/reconcile/engine.ts` (pure, 12 unit tests). Persistence in
  `run.ts` upserts `reconciliation_matches` + new `reconciliation_tasks` table.
  Triggered three ways: scheduled Nitro task every 30 min (`reconcile:run`,
  offset 5 min from sync), inline after every successful sync, and on-demand
  via `POST /api/reconcile/run`. UI accept/reject endpoints live at
  `/api/reconcile/matches/[sessionKey]/{accept|reject}` and task management at
  `/api/reconcile/tasks/[id]/{resolve|dismiss}`.
- **Stats progress endpoint** at `GET /api/stats/progress` returns per-race
  CTL trajectory (with projection to race day), weekly adherence (planned vs
  actual hours, status-bucketed), 8-week sport balance, 14-day readiness
  trend, and current form. Single source of truth shared with the AI
  insights generator.
- **AI insights** — `gpt-4o-mini` JSON-mode generation
  (`server/services/insights/openai.ts`), Zod-validated payload, persisted in
  `ai_insights` (kind `weekly_summary`). Rate-limited (5/day, admin bypass).
  UI: `StatsInsightsPanel` renders 3–5 categorised cards
  (load/recovery/consistency/race_readiness/balance/celebrate) with severity
  tones.
- **Redesigned stats page** integrates insights panel, race progress cards
  with CTL projection, weekly adherence, sport balance ring, and readiness
  mini-trends alongside existing form curve + heatmap.
- **Redesigned `/plan` page**: week-at-a-time view with switcher (prev /
  next / dropdown), week targets card (planned vs actual hours, completion
  ring, sport mix, intensity distribution), 7-day strip with per-day sport
  dots + completion progress, focused-day session detail, weekly check-in
  card, and race countdown. Phase timeline + "all weeks" overview accessible
  via collapse. Selected week is URL-synced via `?week=N`.

### Phase 7 — Polish & production
Mobile audit, empty/loading/error states, Sentry, rate limiting, CI, backup, go-live.

---

## 6. Feature Migration Inventory

| Current feature | Old repo location | New repo status |
|---|---|---|
| intervals.icu sync | `server/intervals-icu.js` | ✅ `server/services/sync/` |
| Wellness sync | embedded in intervals-icu.js | ✅ `server/services/sync/normalize.ts` |
| Reconciliation engine | `server/reconciliation.js` | ✅ ported → `server/services/reconcile/engine.ts` (Phase 6) |
| AI coach chat | `server/ai-coach.js` | ✅ rebuilt → `server/services/coach/` (Phase 5) |
| Policy engine | `server/plan-policy-engine.js` | ✅ rebuilt → `server/services/coach/policy.ts` (Phase 5) |
| Plan personalization | `server/plan-personalization.js` | superseded by AI generation (Phase 2) |
| Static training plan JSON | `data/training-data.json` | ✅ AI-generated per user (Phase 2) |
| AI workout analysis | embedded in ai-coach.js | ✅ rebuilt → `server/services/insights/openai.ts` (Phase 6) |
| Auth | hand-rolled in index.js | ✅ better-auth |
| Session logs / completion | index.js | ✅ Phase 4 — `server/api/plan/sessions/[id]/log.*` |
| Weekly check-ins | index.js | ✅ Phase 4 — `server/api/plan/checkins/[weekNumber].put.ts` |
| Custom workouts | index.js | ✅ Phase 4 — `server/api/plan/sessions/custom.post.ts` + override endpoints |

---

## 7. Open Decisions (not yet locked)

### 7.1 Plan regeneration semantics
When user changes profile (FTP, race date) mid-plan:
- Small changes → auto-recompute zones, shift schedule
- Big changes → explicit "regenerate plan" button
- Past completed sessions preserved as history

### 7.2 Reconciliation trigger
Currently planned as a Nitro scheduled task. After plan gen ships (Phase 2), reconciliation can auto-match synced activities to planned sessions.

### 7.3 AI coach model
Default `gpt-4o-mini` for chat; upgrade to `gpt-4o` for plan generation. A/B by user if quality differs.

---

## 8. Risks & Mitigations

| Risk | Mitigation |
|---|---|
| AI plan generation produces incoherent plans | Strict Zod schema + heuristic validation; user can regenerate; coach can fix |
| intervals.icu API changes | Sync failure is non-blocking; retries via scheduled task |
| Scope creep on UI polish | Phases sized 1–2 weeks; Phase 7 is for polish |
| Solo developer burnout | Each phase ends in something usable |
