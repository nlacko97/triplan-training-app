# Understanding your data: TriPlan vs Garmin, and what to build next

*Review, 9 Nov 2026. Based on the code and on screenshots of the running app (Laszlo's real data, light desktop): Home, Fitness, Health, Records, Season, Technique, Calendar, Races and a long-ride activity page. Mobile layouts were rendered but not reviewed in detail.*

## Status (shipped 9 Nov 2026)

| Item | Status | Where |
|---|---|---|
| Problem 1: one race-day projection | **Shipped.** One `projectRaceFitness` (plan where weeks have sessions, else current rhythm), basis labelled on both surfaces. Vitoria: 77.1 on both. | `server/services/insights/projection.ts`, `RaceProgressCard.vue`, `/season` header |
| Problems 2–3: volume units, partial week | **Shipped.** Time (default) or load stacked by sport; km only per sport; current week = "so far" + dashed ghost of the plan. Comparisons clipped to the same elapsed day. | `server/services/insights/volume.ts`, `StatsWeeklyProgress` |
| Problem 4: PMC chart | **Shipped.** CTL solid area, ATL faint, TSB in its own zoned band, annotations on top. | `StatsFormChart`, `app/utils/formZones.ts` |
| Problem 5: statistics jargon | **Shipped.** Plain confidence ("very likely real · 177 readings"), statistics behind "The numbers". | `server/services/health/insights.ts`, `HealthInsightList`, `HealthTrendPanel` |
| Problem 6: jargon labels | Owned by the Learn knowledge-bank session. | |
| Problem 7: races as a list | Not now (deferred). | |
| Problem 8: "Together … NOT TOGETHER" | **Shipped.** "Matched by GPS · Wrong match?"; suggestions carry a "Not confirmed" chip. | `TogetherRow.vue` |
| Problem 9: readiness ×4 | **Shipped.** The ring shows it once; a "what changed" line explains the move; the prescription and strip no longer repeat it. | `pages/health.vue`, `RecoveryAdvice.vue`, `RecoveryStrip.vue` |
| Problem 10: nav | **Shipped.** Progress in the nav and command palette. | `nav-items.ts` |
| #1 Progress page | **Shipped.** Efficiency clouds, small multiples (bike/run/swim/engine) with then → now. | `/progress`, `server/services/progress/`, `shared/efficiency.ts` |
| #3 Curves through time | **Shipped on Progress** (the `/records` 5-point profiles stay). | `server/services/progress/curves.ts`, `ProgressCurveChart` |
| #4 Intensity mix | **Shipped** (weekly bars vs the phase's intended mix). The season "where did my hours go" view is not built. | `server/services/progress/intensity.ts`, `ProgressIntensityMix` |
| #5 Annotation layer | **Shipped** on Progress and Fitness. The cycle layer (Emma only) is not built. | `ProgressTimelineMarkers` |
| #2, #6–#10 | Not now. | |

## The short answer

**Yes for single days and single sessions, not yet for "am I improving?"**

TriPlan already explains a session or a morning far better than Garmin Connect. It doesn't yet answer the question the app was built for: am I getting fitter, faster or more efficient, and why? The pieces exist, but they are spread over seven pages, and the clearest progress signal (your threshold history) is stored and never drawn.

The 81 analyses in `tmp/analyses/` point the same way, along with the hand-made HTML visuals (`hrv-record.html`, `…70.3-prep-visual.html`). Most of the deep understanding still happens in chat, not on a page.

## Where TriPlan already beats Garmin

| | Garmin Connect | TriPlan |
|---|---|---|
| **Why a number is what it is** | Black-box scores (Training Readiness, Body Battery, Training Status). You get a label, rarely the reason. | Insights show the sample size, baseline and method ("hard days are followed by HRV −19%, n=177"). Technique explains each metric and adjusts for pace. |
| **Activity deep dive** | Stacked charts and a list of numbers. | A verdict line, coach's take using your RPE, decoupling and durability, efficiency, peak bars, plan vs actual, a map replay with ghost compare, and splits linked to the map. |
| **Plan context** | Mostly none. Garmin Coach is separate from analysis. | Every surface knows the plan: today's directive, plan vs actual, week board, Season river with phases. |
| **Triathlon** | Multisport is an afterthought; swim analysis is thin. | Built for three sports: CSS, 100 m swim splits, bricks, races with pacing and fuel tables. |
| **Cross-metric relationships** | Never shown. | Load → next-day HRV lag, recovery vs load, sweat vs temperature. |
| **Personal baselines** | Partly (HRV status band). | 60-day HRV/RHR baselines ± 0.75 SD with a staleness flag, and pace-adjusted residuals for run form. |
| **Season view** | Nothing like it. | Season river: zoomable load, CTL, phases, races, tests and HRV in one frame. |
| **Look and feel** | Busy and widget-heavy; every metric has its own colour. | A calm, typographic design system with sport colour tokens. It feels like one product. |

## Where Garmin is still better (be honest about these)

- **Simple progress lines.** Garmin's VO2max, lactate-threshold, FTP and race-predictor history charts are basic, but they answer "am I improving?" in one tap. TriPlan has no equivalent page.
- **Load focus.** The low-aerobic / high-aerobic / anaerobic bars show at a glance whether your intensity mix matches what you need. TriPlan has polarization only per session, never per week or per block.
- **Zero setup and the watch.** Glances and widgets on the wrist and phone. This is not worth competing on.
- **Garmin Connect+ (2025)** added AI "Active Intelligence" insights and custom performance dashboards. The gap on "insights" is narrowing, but Garmin still won't show its working or connect insights to a plan.

## Problems found while reviewing

These are small, but each one costs trust in the numbers.

1. **Race-day fitness is projected two different ways.** Fitness → Race progress shows Vitoria race-day CTL **79.3**. The Season header shows **Race CTL 0**, and its dashed projection decays to zero, because the rolling plan has no sessions in its future weeks. Use one projection everywhere. When planned weeks are empty, fall back to "if you keep your current rhythm".
2. **Training volume adds swim, bike and run km together** (the "1939 km" headline). One swim km and one bike km are not comparable. Default to hours or load stacked by sport, and show km only per sport.
3. **The current partial week drops the volume curve to 0.** On a Monday it looks like you stopped training. Show the current week as "so far" plus a ghost of the planned total.
4. **The PMC chart is hard to read.** CTL, ATL and TSB share a plot with two y-axes, and ATL/TSB swing so much that CTL (the line that matters) disappears.
   - Make CTL a solid area and ATL faint.
   - Move TSB to its own band underneath, with coloured zones (fresh / grey zone / productive / overreaching).
5. **Statistics jargon in insights**, e.g. "Mann-Kendall Z = 4.79", "t = −5.5". Technique already does this better: a plain headline, with the numbers behind "The numbers". Use that pattern on Health too, e.g. "very likely real · 31 readings".
6. **Sessions are labelled jargon without explanation.** Examples: "VI 1.24", "Polarization index 0.91", "decoupling 2.3%", "Sweet spot 16:20". Nothing tells a newcomer what these mean. The knowledge bank (separate plan) fixes this with inline explainers.
7. **Races are a bare list.** Past races (Zell 5:54:22, X-Man) show no result, splits, or comparison with the prediction.
8. **"Together with Emma … NOT TOGETHER"** on the activity page reads as a contradiction.
9. **Readiness 75 appears four times on Health:** ring, directive, prescription and strip. Show it once, then say what changed.
10. **Fifteen nav destinations.** Progress lives on Fitness, Technique, Records, Season, Health, Races and Calendar. Nothing says "start here to see progress".

## What to build: ranked by how much it helps you understand your data

### 1. Progress page: "Am I getting fitter?" ★ highest value

This is one page, with a shared time axis. Each sport gets two or three markers drawn as small multiples, with "then → now" deltas and annotations.

| Sport | Marker | Data you already have |
|---|---|---|
| Bike | FTP history (step line) and best 20′ per month | `athlete_threshold_history`, records bests |
| Bike | **Power at a fixed HR** (e.g. avg W on steady rides in 125–135 bpm) | activity streams / summaries |
| Run | Threshold pace / CS history | `athlete_threshold_history`, test sessions |
| Run | **Pace at a fixed HR** (GAP on easy runs in your Z2 band) | technique EF rows |
| Swim | CSS history, and pace per 100 at a fixed stroke count | thresholds, swim sets |
| Engine | CTL, Garmin VO2max, resting HR | wellness |

**Signature visual: the efficiency cloud.** Draw each easy run as a dot (x = pace, y = average HR), coloured by month, with one fitted line per month. When the lines shift right and down, you are fitter: same heart rate, faster pace. Anyone understands it in two seconds, and Garmin cannot draw it. Do the same for the bike with W and HR.

Every chart carries **annotations**: tests, races, illness (e.g. GI virus on 12 Oct), threshold changes and travel. Without context, a dip in the line is just noise.

### 2. Benchmarks: the same effort, over time

TriPlan's `find_similar_sessions` and the ghost picker can already find repeats. Name them and chart them:

- the home Făget climb (16 rides)
- 10×1k on the track
- 25×100 swims at CSS
- the Sunday long-ride loop

Draw each attempt as a row, with reps as bars (pace/power with HR inside), newest on top. It turns "was today good?" into a fair comparison with yourself.

### 3. Power and pace curves through time

The record profiles have only 5 points on a linear axis. Replace them with:

- **Mean-max curve on a log time axis**, this season vs last season vs all-time, with the gap shaded.
- **Curve heatmap:** months across, durations down, colour = % of all-time best. You can see which energy systems you have been training.

### 4. Intensity mix per week and per block

Show stacked three-zone bars per week (below LT1 / between / above LT2), built from time in zone with HR for runs and power for bikes. Draw the block's intended mix as a target line. This is Garmin's "load focus", but transparent and plan-aware.

Add a season "where did my hours go" view (sport × zone) beside it.

### 5. One annotation layer everywhere

Build a shared `<TimelineMarkers>` component that draws, on every time-series chart:

- races and tests
- illness and travel (from `coach_notes`)
- threshold changes
- plan phases
- the cycle, Emma only and owner-only

Context is what turns charts into understanding. Your weekly memory files are essentially hand-written annotations.

### 6. Year over year

- **Cumulative hours by sport:** this year vs last.
- **CTL aligned to race day:** Zell 2026 vs Vitoria 2027, plotted as "weeks before race".

You have data from January 2025, so the first comparison is possible now.

### 7. "What helps me": a personal relationships explorer

Health already computes load → HRV relationships. Make it explorable: pick X (sleep, HRV vs baseline, TSB, temperature, hours since the last hard day) and Y (session RPE, efficiency, decoupling, debrief feel). Show a scatter with a plain-English verdict and the n.

Keep the existing statistical guardrails, and label weak results as weak.

### 8. Races as a history

For each race show:

- a result card with splits (the Zell result exists)
- prediction vs actual
- the same distance over the years (X-Man 3:26 → this year)
- the build that led into it, as a mini Season river

Put it on `/races/[id]`.

### 9. Week in review

A Sunday page (the Sunday re-plan already computes most of this):

- planned vs done
- intensity mix vs intent
- the best effort of the week
- whether efficiency markers moved
- how recovery responded

Five small charts and three sentences. It's the habit loop that teaches someone to read their data.

### 10. Fixes that come almost free

- Show peak bars on the activity page as **% of your season best**, not just watts.
- Draw the CSS line on swim 100 m split charts.
- Add one-tap explainers on every metric label, which hooks into the knowledge bank.

### Existing feature-wall ideas

- **Time-machine scrubber:** pair it with Progress once the page exists.
- **Session glyphs:** good for Calendar and Benchmarks.
- **Season ridgeline:** mostly covered by the Season river, so lower priority.
- **Consistency chain:** the motivation side, not understanding.

## Suggested order

1. Fix problems 1–4 (projection, volume units, partial week, PMC). Small, and they restore trust.
2. Progress page with the efficiency cloud, threshold history and annotations (#1, #5).
3. Benchmarks (#2), then curves through time (#3).
4. Intensity mix (#4) and Races history (#8).
5. Year over year (#6), the relationships explorer (#7) and Week in review (#9).
