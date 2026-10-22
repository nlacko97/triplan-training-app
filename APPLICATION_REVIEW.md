# TriPlan — Formal Application Review

_Reviewer pass over the full codebase (pages, components, AI services, sync, schema)._
_Date: 2026-06-16_

---

## 0. Executive summary

TriPlan is **far more mature than the README suggests** (README says "Phase 1"; the code is well into Phase 6+). It already ships a deterministic periodisation engine, an LLM session generator with serious post-processing guards, a policy-gated AI coach with apply/revert, reconciliation of planned-vs-synced workouts, a strong activity-detail page with synchronized stream hover, and computed training-status analytics. The engineering quality of the AI plumbing in particular is high.

The problems are **not architecture** — they are (a) a handful of concrete data-plumbing bugs, (b) good analytics that are computed server-side but never rendered, (c) UI scaffolding that shipped to production, and (d) an under-powered coach model doing a task that needs more grounding and a stricter contract.

### The five highest-leverage fixes (do these first)

1. **The coach is blind to recovery data — confirmed bug.** `server/services/coach/context.ts` reads `p.hrv`, `p.sleepHours`, `p.readiness` from the wellness payload, but the normalizer stores `hrvRmssd` and `sleepDurationSec`, and intervals.icu never sends `readiness`. So **every coach turn sees `hrv: null, sleepHours: null, readiness: null`.** Your own `insights/builder.ts` already reads the correct fields and even documents this. This alone explains a large share of "the coach is genuinely bad."
2. **The ramp diagnosis you want on Stats already exists** — `trainingStatus` (rampPerWeek, ACWR + zone, monotony, strain, headline) is computed in `insights/builder.ts` and returned by `/api/stats/progress`, but `stats.vue` drops it (the page's `Progress` type omits it). Render it; it's free.
3. **Three form charts ship live.** `stats.vue` renders `FormVariantA/B/C` simultaneously under a literal "TEMP: three form-chart options to choose from" comment. Pick Option 2, add hover, fold in the ramp diagnosis, delete the rest.
4. **The coach model is under-powered for plan edits** (`gpt-4o-mini`, JSON mode not structured-outputs, 1800 tokens, no fitness numbers in context). This is why "plan modifications are often completely flawed."
5. **No map on the activity page because GPS is never extracted.** `streams.get.ts` pulls watts/hr/altitude/cadence/velocity/time but **not `latlng`**, which intervals.icu does provide. The map is one stream away.

---

## 1. Design review

### 1a. Homepage (`app/pages/index.vue`)

**Current:** greeting, a plan CTA / active-plan summary, a profile-completion banner, four static stat tiles (FTP, CSS, races, plan weeks), and three "explore" jump cards. It's a launcher, not a hub. None of it changes day to day, and the highest-value data the app already computes (today's session, readiness, form, race countdown) is absent.

**Recommendation — turn it into a true morning command center.** Everything below already exists in your endpoints/components; the homepage just has to compose them:

- **Today hero** — reuse `PlanTodayHero`. What to do right now, with one-tap "done/skip."
- **Readiness + directive** — the `computeReadiness` logic (currently in `health.vue`) plus `trainingStatus.headline` (already computed). One line: "HRV suppressed 3 days running — keep today aerobic."
- **Form snapshot mini** — TSB + trend arrow from `formNow` (already returned by `/api/stats/progress`).
- **Race countdown + projected fitness** — from `raceProgress` (already computed, with taper-aware projection).
- **Week-at-a-glance** — planned vs done strip from `weeklyAdherence` (computed, currently unused).
- **One proactive coach nudge** — a single grounded insight, deep-linking into Coach.

Net: the dashboard should answer "what do I do today, and am I OK?" before it offers navigation. Pull `computeReadiness` out of `health.vue` into a composable so Home and Health share it.

### 1b. Plan (`app/pages/plan/index.vue`)

**Current:** a strong "hybrid lens" — WeekHero → BlockJourney + LoadChart arc → WeekSwitcher → 7-day DayStrip → single focused DayDetail → checkin/coach notes. But you inspect **one day at a time**, there's **no week grid** showing all sessions at a glance, and **no drag-to-reschedule**.

**Recommendations:**

- **Add a 7-column week board (Mon–Sun)** rendering every session as a compact card — the "calendar type view to see all weekly workouts at a glance" you asked for. Keep `DayDetail` as an expand/side panel for the focused day. This is the single most-requested missing view.
- **Drag-and-drop reschedule.** Backend support is *partially* there: `move_session` exists via `session_schedule_overrides`, but the policy engine **forbids cross-week moves** (`policy.ts`: moves must stay within `weekNumber`). So:
  - Within-week drag → wire straight to the existing move path.
  - Cross-week drag → either relax the override to allow a different week, or compose delete+add (the coach already does this). Decide and document.
  - Use optimistic UI with **snap-back on policy rejection**, and show the **live week-load delta** while dragging (you already compute phase caps in `policy.ts`) so a user sees "drops a 2nd hard day next to Thu — flagged" before releasing.
- **Unify planned + actual into one calendar (biggest IA win).** Right now planned sessions live only in `/plan` and completed activities live only in `/calendar`. They're the same timeline. Overlay them (planned ghost + actual filled, with reconciliation status) so the calendar becomes the single source of truth for "what I should do and what I did."

### 1c. Stats (`app/pages/stats.vue`)

You named specific asks; here they are, mapped to code:

- **Form snapshot — pick Option 2 and develop it.** `FormVariantB` (dual-axis CTL/ATL on the left, TSB on the right with a zero line and fresh/fatigued tints) is the correct TrainingPeaks-grade read. Ship it; delete the "Option 1/2/3" scaffold (`stats.vue:226–240`, marked TEMP).
- **Make it respond to hover.** Add a vertical crosshair that reads out CTL/ATL/TSB + date on hover. You already have an excellent shared-hover model in `ActivitiesStreamChart` (`globalHoverFrac`) — reuse that interaction.
- **Fold in the ramp diagnosis from Option 3.** Don't keep Option 3 as a separate chart — surface its *meaning*. `trainingStatus` already gives you `rampPerWeek`, `acwr` + `acwrZone` (detraining/optimal/caution/high_risk), `monotony`, `strain`, and a written `headline`. Render a "Training status" band above/beside the chart: ramp/week with safe-band coloring, ACWR gauge, monotony flag, headline sentence. **This is the diagnosis you want and it's already in the API** — `stats.vue` just needs to add it to its `Progress` type and render it.
- **Volume graphs less bland.** Overlay **planned vs actual** (use the unused `weeklyAdherence`), draw a target line, color bars by adherence status, add hover totals, and optionally overlay the CTL line so volume and fitness read together.
- **Replace Weekly Load + Heatmap** (you're right they're low-value) with data-driven modules:
  - **Power/pace curve progression** — best efforts over time (you already compute a power curve on the activity page; aggregate it).
  - **PR / best-efforts tracker** — fastest 5k, longest ride, biggest week, with "season best / all-time" badges.
  - **Sport-specific fitness trend** — FTP / CSS / threshold-pace over the season.
  - **Consistency / streaks** — days-per-week trend, longest streak (more motivating than a heatmap).
- **Note:** the page doc-comment promises an "AI insights panel" that the template never renders — either build it on top of `buildInsightsContext` or remove the stale promise.

### 1d. Health (`app/pages/health.vue`)

**Current:** readiness ring + vitals, RecoveryAdvice, a large 28-day `WellnessHeatGrid` ("recovery map"), physiological trend tiles, subjective tiles, and a "Recent entries" journal.

**Recommendations (matching your asks):**

- **Shrink the recovery map.** Constrain it to a compact 14-day strip or a single readiness sparkline with warning dots; keep the hover detail panel. It currently dominates the page for marginal insight.
- **Drop "Recent entries."** It's redundant with the heat grid + trend tiles. Reclaim the space.
- **Add higher-value modules:**
  - **HRV vs baseline band** — rolling 7-day mean ± SD with a suppressed/normal/elevated status. This is the single most actionable recovery signal and right now it's just an average tile.
  - **Recovery-vs-load overlay** — plot readiness/HRV against daily load/ATL. Shows whether fatigue is tracking your training. This connects Health → Training and is a genuine differentiator.
  - **Plan-aware daily directive** — "Plan has VO2 today; HRV is 15% below baseline → consider Z2," deep-linking to Coach/Plan. Ties the three surfaces together.
  - **Sleep consistency / sleep debt** and **7d-vs-28d trend chips** per metric.

### 1e. Activity page (`app/pages/activities/[id].vue`) — full overhaul

**Current:** a genuinely good analytical page (sport-tinted hero, hero metrics, workout estimator, power/pace curve, synchronized stream charts, zone distribution, feel/RPE, splits, details). But it's a *spreadsheet with charts* — no map, no connection to the plan or the season, no PR context, nothing social or "yours."

**Competitor read:**
- **Strava** — route map as hero, segments/leaderboards, kudos/comments, photos, "relative effort," matched PRs.
- **TrainingPeaks** — planned-vs-executed compliance, peak power/pace tables, coach comments.
- **intervals.icu** — power/HR curves, interval auto-detection, HR/power decoupling & efficiency, **"this activity moved your CTL +X."**
- **Garmin** — map, training effect (aerobic/anaerobic), recovery time, race predictor.

**Recommended new approach — make the route and the plan-tie the stars:**

1. **Map as hero.** Extract the `latlng` stream (one line in `streams.get.ts`; intervals.icu provides it) and render with **MapLibre GL** (free, no token) or Leaflet. **Paint the polyline by the selected metric** (pace/power/HR/elevation) and **wire it to your existing `globalHoverFrac`** so scrubbing a stream chart moves a marker along the route. The "metric-painted route + synchronized scrub" is the signature interaction competitors don't combine well.
2. **"What this did to your fitness."** You already store per-activity `atl/ctl/tsb` in `normalize.ts`. Show the activity's impact ("+2.4 fitness, +9 fatigue; form 3 → -6") and a before/after micro-curve. Ties a single session to the macro story — intervals.icu does this and athletes love it.
3. **Planned vs executed.** You already have a **reconciliation engine.** When an activity matches a planned session, overlay the planned structure against what was actually done with a compliance %. **This is the unique plan↔activity tie Strava structurally cannot do.**
4. **HR/power decoupling + efficiency factor** for endurance sessions; **best-efforts table** (peak 5s/1m/5m/20m power; fastest 400m/1k/5k) with PR badges.
5. **"Connecting features that make it yours":**
   - **Auto-generated narrative** ("Controlled negative-split tempo; HR drifted 4%. 2nd-longest ride of the block.").
   - **Compare to similar past sessions** (same workout type / route) → progression.
   - **Coach comment thread on the activity** — extends the coach to specific sessions.
6. **Visual:** full-bleed map hero with the sport-gradient, PR badges, the narrative as a magazine-style lede, then the analytical charts below.

---

## 2. Feature review

### 2.1 AI plan generation — viable, with fixable inconsistency sources

**Verdict: keep it; the architecture is sound.** Deterministic skeleton owns periodisation (excellent — kills a whole class of bugs), single LLM pass fills sessions, and post-processing enforces min durations, weekly volume, and block structure. This is well-built.

**Where inconsistencies come from, and what to do:**

- **Cross-block incoherence.** Weeks are generated in independent ≤2-week batches (`partitionWeeksIntoBlocks`); the model never sees the adjacent block, so progression can jump at boundaries (long ride 3h in wk4, 2h in wk5). **Fix:** pass a compact "previously" summary into each block (last week's session skeleton + long-ride/run durations) so progression stays monotonic.
- **Structure rescaling can corrupt intervals.** `rescaleBlocks` scales block durations proportionally; for `set` blocks with `reps`, this breaks the `count × steps` invariant (a 32-min set rescaled to 28 no longer matches its reps). **Fix:** recompute set duration from `reps`, never proportional-scale a reps block.
- **The "no-zone = endurance" heuristic is risky.** The volume guard treats any session without a zone as easy and may trim/extend quality work. **Fix:** require `zone` on every block in the schema and classify intensity from structure, not regex/absence.
- **Synthesised filler.** The volume guard injects "Aerobic spin (auto-balanced)" sessions and floors short sessions up to phase minimums regardless of intent — occasionally producing sessions the athlete wouldn't do. Acceptable as a backstop, but log when it fires and consider a stronger generation pass so it fires less.
- **Reconsider the "no critique pass" decision (per your saved design notes) — but keep it deterministic, not an LLM.** Extend the existing guard into a cheap deterministic **lint**: sport balance, hard-day spacing, brick placement after long ride, long-session progression monotonicity. Flag/fix violations in code. Cost stays flat; most "inconsistencies" disappear.
- **Model headroom.** `gpt-5-mini` at `reasoning_effort: 'minimal'` is deliberately minimal. Consider bumping reasoning to `'low'` for the **build/peak weeks of the A-race block only** (the quality-sensitive ones), leaving base/recovery at minimal — small cost, better session craft where it matters.

### 2.2 AI coach — why it's bad, with concrete fixes

This is your biggest quality gap and the most fixable. Root causes, all from the code:

1. **Blind to recovery (the confirmed bug).** `context.ts` maps `hrv`/`sleepHours`/`readiness` that don't exist in the stored payload → the coach always sees nulls for HRV, sleep duration, and readiness. **Fix:** map `hrvRmssd`, `sleepDurationSec/3600`, `restingHr`, `sleepScore` exactly like `insights/builder.ts` already does.
2. **Under-powered model + thin context.** `gpt-4o-mini`, temp 0.3, **JSON mode (not strict structured outputs)**, 1800 tokens, ±2 weeks of plan only, and **no computed fitness state** (CTL/ATL/TSB/ramp/ACWR are never passed). For multi-step plan reasoning that's too little. **Fixes:** (a) escalate to a stronger model for plan-change turns (cheap-classify intent, escalate only when actions are likely); (b) switch to **structured outputs / tool-calling** so action shapes are enforced by the API — kills the "invents an `action` key" failure the prompt currently fights in prose; (c) inject `trainingStatus` so the coach reasons from real fitness numbers.
3. **Proposes then gets rejected.** The prompt lists policy thresholds but the model can't compute baselines, so it proposes out-of-bounds edits the policy engine rejects ("suggested something then said it couldn't"). **Fixes:** precompute and inject per-week current load, baseline long-run/ride durations, and remaining headroom per phase cap; and **auto-repair once** on policy rejection by feeding the violation back (you already do exactly this for plan generation — the coach doesn't).
4. **Structured-workout edits are fragile.** `update_session` forces the small model to re-emit the entire `target.structure.blocks`; it drops/garbles them. **Fix:** add deterministic edit primitives the apply engine executes ("scale_duration", "convert_to_z2", "swap_long_day"), or support patch/merge semantics for `target`, instead of asking a small model to regenerate full structured JSON.
5. **No durable athlete memory.** Each turn re-derives; history is trimmed to 8 messages. Maintain persistent "coaching notes" (prefers morning long rides, calf niggle, hates the trainer) fed into every turn.

### 2.3 Other features — quick viability pass

- **Reconciliation (planned↔synced matching):** strong and underused in the UI. Surface it on the activity page (compliance) and let confident matches auto-complete plan sessions (the merge logic already exists in `plan/index.vue`).
- **intervals.icu workout push:** niche but a real moat for triathletes; keep.
- **Sync/normalize:** solid; the bug surface is in *consumers* reading wrong field names (coach), not the normalizer.

### 2.4 Ten new features to differentiate from Garmin / Strava / TrainingPeaks / intervals.icu

Your unique position: **you own the full plan → coach → execution → recovery loop with an LLM in the middle.** None of the incumbents do. Lean into the loop.

1. **Self-adapting plan.** Nightly: compare planned vs actual (reconciliation) + recovery (HRV/sleep) → auto-propose next week's adjustments ("missed 2 bikes, HRV suppressed — here's a reshuffled week"), one-tap accept. **No competitor auto-adapts a periodised tri plan from watch + HRV. This is THE differentiator.**
2. **Race-day execution & pacing plans.** Per A-race: discipline-by-discipline power/HR/pace targets + hourly fueling, from FTP/CSS + course. Export to watch. (TP charges for this; you can generate it.)
3. **Conversational analytics — "explain my training."** "Why am I slower than last year?" / "Is my run limiting my tri?" grounded in full history (you already have `buildInsightsContext` + streams). NL business-intelligence over the athlete's own data.
4. **Workout-by-feel auto-regulation.** One-tap morning readiness → today's targets auto-scale (intervals shifted to today's HRV). A daily green/amber/red light tied to the plan.
5. **Limiter detection + targeted micro-blocks.** Analyze decoupling, durability (back-half fade), zone distribution, sport balance → name the #1 limiter and auto-insert a focused block. Coaching IP the incumbents lack.
6. **Multisport-aware fatigue model.** Sport-specific load + a combined "triathlon readiness" that knows a hard run costs more than equal-TSS bike. Most tools treat all TSS equally.
7. **Course-specific preparation.** Select/upload the race GPX → plan emphasizes course demands (climbing/heat/altitude) and generates course-matched bricks/long sessions.
8. **Fueling & gear tracker tied to sessions.** Carb-intake targets per long session (gut training), wetsuit/chain/tire tracking. Practical tri pain points; fueling tied to the plan is unique.
9. **Season architect.** A drag-the-season timeline: place A/B/C races, auto-generate macro-periodization with peaks aligned. You already have the skeleton engine — expose it as an interactive planner.
10. **Race/season recaps + accountability pods.** Auto-generated post-race report card (executed vs plan, what worked) and small private pods (3–5 athletes) with shared check-ins/nudges — the connecting/social layer, without Strava's noisy global feed.

---

## 3. Prioritized roadmap

**Quick wins (hours–days, high impact):**
- Fix the coach wellness field mapping (`context.ts`) — instantly better coach.
- Remove the 3-option form scaffold; ship dual-axis + add hover.
- Render `trainingStatus` (ramp/ACWR/monotony) on Stats — already in the API.
- Overlay `weeklyAdherence` on the volume chart — already computed.
- Shrink the recovery map + drop "Recent entries" on Health.
- Recompose the homepage from existing components (TodayHero, readiness, formNow, raceProgress).

**Medium (1–2 weeks):**
- Activity map: extract `latlng` + MapLibre + sync to `globalHoverFrac`.
- Plan week board + drag-to-reschedule (relax cross-week move policy).
- Coach upgrade: stronger model on plan-change turns, structured outputs, inject `trainingStatus`, auto-repair on rejection.
- Plan generation: cross-block "previously" context + reps-aware rescaling + deterministic lint.

**Bigger bets (differentiation):**
- Self-adapting plan (feature #1).
- Race-day execution plans (#2).
- Limiter detection (#5).

---

### Appendix — concrete code references

- Coach wellness bug: `server/services/coach/context.ts` (~L323–339) vs `server/services/sync/normalize.ts` `normalizeWellness` (`hrvRmssd`, `sleepDurationSec`) and the correct mapping in `server/services/insights/builder.ts` (~L388–404).
- Ramp diagnosis computed but unused: `insights/builder.ts` `computeTrainingStatus` → `/api/stats/progress` returns `trainingStatus`; `app/pages/stats.vue` `Progress` type omits it.
- Temp form scaffold: `app/pages/stats.vue` L226–240.
- No GPS extraction: `server/api/activities/[id]/streams.get.ts` L184–198 (no `latlng`).
- Cross-week move forbidden: `server/services/coach/policy.ts` move_session check; `apply.ts` `doMove`.
- Plan post-processing guards: `server/services/plan/generator.ts` (`enforceWeeklyVolume`, `normalizeStructure`, `rescaleBlocks`).
- Coach model/contract: `server/services/coach/openai.ts` (gpt-4o-mini, json_object, 1800 tokens); `server/services/coach/prompt.ts`.
