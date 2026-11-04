/**
 * Seed the feature wall (/admin/features) with the first batch of ideas.
 *
 *   npx tsx server/scripts/seed-feature-wall.ts
 *
 * Idempotent: a card whose slug already exists is left alone, so edits made on
 * the wall survive a re-run. Cards are authored by the first admin account.
 */
import 'dotenv/config'
import { eq } from 'drizzle-orm'
import { useDb, schema } from '../db/client'
import type { FeatureCreateInput } from '../../shared/schemas/features'

type Seed = FeatureCreateInput & { slug: string; status?: 'idea' | 'researching' }

const CYCLE_BODY = `## The honest summary

"Cycle syncing" as sold by apps (follicular = go hard, luteal = go easy) is **not** supported by good evidence. The best meta-analysis found, at most, a trivial dip in performance in the early follicular phase, from mostly low-quality studies that disagree with each other. Newer reviews restricted to rigorous studies mostly find no phase effect on endurance, power or strength.

What *is* real: individual athletes differ a lot, symptoms (cramps, fatigue, poor sleep, GI upset) hit some athletes hard, and the wearable signals we already read (resting HR, temperature, sometimes HRV) shift across the cycle. So the product is **cycle-aware, not cycle-synced**: log it, show each athlete her own pattern, and adjust only what she reports or her data shows.

## What the research gives us to build on

- **Resting HR rises about 2-4 bpm in the luteal phase** and distal skin temperature about 0.3-0.5 °C. HRV is the least consistent of the signals. Our readiness flag (7-day HRV vs 60-day baseline) will therefore misread a normal luteal week as "low recovery" for some athletes. A phase-aware baseline is the most concrete, defensible win.
- **Heat:** core temperature is higher in the luteal phase and one hot-condition study found worse time-trial performance then. Individual, so surface it as a race-day heat note, not a rule.
- **Fuelling:** evidence conflicts. A 2023 perspective sees no clear reason to change carbohydrate by phase; other reviews suggest luteal-phase glycogen/protein effects. Don't prescribe phase-based fuelling; do watch sodium and over-drinking on long luteal-phase sessions.
- **Contraceptives:** roughly a third to two thirds of athletes use some form. Reviews find small or no performance deficit. On the pill there is no ovulatory cycle to sync to, so **ask, never infer**.
- **Phase can't be assumed from a calendar.** Researchers say real phase needs a measured LH surge and luteal progesterone. For an app that means: use "days since period start" and the athlete's own signals, not a "you are in your luteal phase" claim.
- **Athletes mostly don't plan around it:** in a survey of 1,086 athletes only 18% considered cycle or contraceptive issues when planning training. Awareness is the gap, not prescriptions.

## What we already have

- intervals.icu wellness already carries \`menstrualPhase\` / \`menstrualPhasePredicted\` (populated on 1 of 1,859 rows in our DB, so almost nobody logs it) and \`tempRestingHR\` (1,116 rows; meaning unverified).
- Garmin has a Women's Health API (cycle + pregnancy tracking) and the intervals forum shows people piping Garmin phases into intervals. It needs Garmin developer-programme access; unclear for the Personal API we use.
- The notebook, coach tools and proposal cards, \`shared/readiness.ts\` and the plan rules are the right hooks. Nothing new is needed on the plan side.

## Proposed build, smallest first

1. **Opt-in cycle log.** Settings toggle, then a 10-second daily check-in: period started, symptom score 0-3, energy. Tracks "hormonal contraception: yes/no/IUD" once. Skippable forever.
2. **Her own pattern.** After 3 logged cycles show resting HR, HRV, temperature and pace-at-RPE against cycle day. Personal evidence beats generic claims.
3. **Phase-aware readiness.** Baseline by cycle day, so a luteal RHR bump stops raising false alarms.
4. **Coach awareness (suggest-only).** A \`get_cycle_context\` tool and note kind. The coach can propose swapping a hard session on a rough symptom day through the existing proposal cards. It never cuts load on phase alone, and never writes a "phase = workout type" template.
5. **Red-flag prompts.** Missed periods for 3+ months, very heavy bleeding or persistent fatigue should point the athlete to a clinician and ferritin check (low energy availability / iron). Standard sports-medicine guidance, to be sourced properly before we ship it.

## Open questions

- Privacy model: this is health data. Encrypted at rest, excluded from the MCP server unless explicitly shared, included in export and delete.
- Does the Personal API expose cycle data, or do we need the enterprise Women's Health API? Or do we just read it back from intervals.icu wellness?
- Perimenopause / irregular cycles: how do we avoid a model that assumes 28 days?
- Wording for contraceptive users and for athletes who don't want this at all (the default must be off and invisible).
`

const FRIENDS_BODY = `## Idea

Athletes in TriPlan already train together (the shared track sessions, the same Sunday ride at two different intensities). Today each of them has to coordinate that outside the app and then reconcile two plans by hand. Make it native: **friends, shared sessions, and one workout that resolves to each person's own targets.**

## How it could work

1. **Friends.** Invite-only already, so friending is a link or code. A friendship is mutual and revocable. Per-friend visibility: nothing, "sessions only", or "sessions + load".
2. **Propose a session.** Pick a day in the plan, tap "Train with…", choose a friend. They get a card; accepting drops a linked session into both plans.
3. **One workout, two athletes.** A \`WorkoutSpec\` is written in % of threshold, so the same structure resolves to Emma's pace and Laszlo's pace. Push goes to both watches through the existing intervals.icu push.
4. **Coach reconciles the week.** If the shared session is a hard day for one and an easy day for the other, the coach proposes the least-bad swap for each. The plan rules (hard-day stacking, load caps) still apply per athlete.
5. **After the session.** Side-by-side recap: same route, time-aligned, each against their own zones. (The track-GPS oval fit already aligns two athletes by time offset.)

## Why it matters

- Retention: training with a friend is the strongest "reason to open the app" we can add.
- It is also the natural on-ramp for the public wall and invites.

## Open questions

- Garmin-only friend with no intervals.icu: do they get the push through Garmin directly?
- What do friends see by default? Health data (HRV, sleep, cycle) must never be shared implicitly.
- Groups (a squad / club) vs pairs only in v1.
- What if the two plans disagree and neither wants to move?
`

const SEEDS: Seed[] = [
  {
    slug: 'cycle-aware-training',
    title: 'Cycle-aware training',
    pitch:
      'Let women log their cycle, see their own pattern in HRV / resting HR / pace, and have the coach and readiness score account for it, without phase-locked workout templates.',
    body: CYCLE_BODY,
    category: 'health',
    effort: 'L',
    status: 'researching',
    evidence: [
      {
        finding:
          'Meta-analysis of cycle phase and exercise performance: at most a trivial dip in the early follicular phase; most included studies were low quality, with large disagreement between them.',
        source: 'McNulty et al. 2020, Sports Medicine (meta-analysis)',
        url: 'https://www.researchgate.net/publication/342901039_The_Effects_of_Menstrual_Cycle_Phase_on_Exercise_Performance_in_Eumenorrheic_Women_A_Systematic_Review_and_Meta-Analysis',
        strength: 'mixed',
      },
      {
        finding:
          'Review limited to high-methodological-standard studies: the majority find no phase effect on endurance, power and strength performance.',
        source: 'J Appl Physiol 2025, systematic review',
        url: 'https://journals.physiology.org/doi/full/10.1152/japplphysiol.00223.2025',
        strength: 'strong',
      },
      {
        finding:
          'Phase should be measured (urinary LH surge, luteal progesterone), not assumed or estimated from the calendar. Argues against assumed-phase study designs.',
        source: 'GSSI Sports Science Exchange on ovarian hormones and female athletes',
        url: 'https://www.gssiweb.org/en/sports-science-exchange/article/history-ovarian-hormones-and-female-athletes',
        strength: 'strong',
      },
      {
        finding:
          '2,596 women, 42,759 logged cycles: resting HR, HRV, respiratory rate and skin temperature all vary across the cycle; resting HR and temperature explain the most.',
        source: 'npj Digital Medicine, wearable cycle study (2026)',
        url: 'https://www.nature.com/articles/s41746-026-02799-9',
        strength: 'strong',
      },
      {
        finding:
          'Wearable study: resting HR is a few bpm higher in the luteal phase; HRV phase effects were only marginal and went in the opposite direction than expected.',
        source: 'JMIR 2019, wearable sensors and menses',
        url: 'https://www.jmir.org/2019/4/e13404/',
        strength: 'mixed',
      },
      {
        finding:
          'Oura ring study (26 young women): higher distal skin temperature and heart rate in the luteal phase, no change in sleep metrics.',
        source: 'Alzueta et al. 2024, J Biol Rhythms',
        url: 'https://journals.sagepub.com/doi/10.1177/07487304241265018',
        strength: 'mixed',
      },
      {
        finding:
          'Hot, humid time-trial: endurance performance was worse in the luteal phase than the follicular phase. Single small study, individual response varies.',
        source: 'Menstrual cycle phase, carbohydrate and heat (PMC4190921)',
        url: 'https://www.ncbi.nlm.nih.gov/pmc/articles/PMC4190921/',
        strength: 'weak',
      },
      {
        finding:
          'No clear rationale to change carbohydrate intake by cycle phase; other reviews read the same literature as supporting more carbohydrate in the luteal phase. Unsettled.',
        source: "Women's health, nutrition and endurance exercise (PMC11018311)",
        url: 'https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11018311/',
        strength: 'mixed',
      },
      {
        finding:
          'Narrative review: symptoms and nutrition should matter more than cycle phase. Hormones are context, not a deterministic performance switch.',
        source: 'Nutrients 2026, symptoms and nutrition vs phase',
        url: 'https://www.mdpi.com/2072-6643/18/7/1144',
        strength: 'mixed',
      },
      {
        finding:
          'Survey of 1,086 athletes in 57 sports: only 18% considered cycle or contraceptive effects when planning training or competition.',
        source: 'Perceived impact of cycle and contraceptives (PMC9468598)',
        url: 'https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9468598/',
        strength: 'mixed',
      },
      {
        finding:
          'Review of 54 studies: oral contraceptive effects on endurance performance and strength are mostly reassuring; progestin-only methods and hormonal IUDs are barely studied in athletes.',
        source: 'Hormonal contraception for female athletes (PubMed 38108091)',
        url: 'https://pubmed.ncbi.nlm.nih.gov/38108091',
        strength: 'mixed',
      },
      {
        finding:
          'Consumer cycle-syncing guides (Gatorade, Superpower) and apps: say the evidence does not support universal phase-based programmes while still recommending tracking. Vendor-published, read as summaries.',
        source: 'Gatorade Sports Science Institute and Superpower guides',
        url: 'https://www.gatorade.com/resources/menstrual-cycle-performance-what-current-science-research-shows',
        strength: 'commercial',
      },
      {
        finding:
          "Garmin's Women's Health API exposes menstrual cycle and pregnancy tracking as JSON with user consent; needs developer-programme access (some features enterprise only).",
        source: 'Garmin Developers, Women’s Health API',
        url: 'https://developer.garmin.com/gc-developer-program/womens-health-api/',
        strength: 'platform',
      },
      {
        finding:
          'Users import Garmin period / follicular / ovulation / luteal entries into intervals.icu wellness; the field only appears when tracking is on.',
        source: 'intervals.icu forum thread',
        url: 'https://forum.intervals.icu/t/import-women-health-data-from-garmin/59800',
        strength: 'platform',
      },
    ],
  },
  {
    slug: 'friends-and-shared-workouts',
    title: 'Friends & shared workouts',
    pitch:
      'Add friends, propose a session together, and push one workout that resolves to each athlete’s own pace and power targets.',
    body: FRIENDS_BODY,
    category: 'social',
    effort: 'L',
    evidence: [
      {
        finding:
          'A WorkoutSpec is written in % of threshold, so one structure resolves to different pace/power for each athlete. Pushes already go through the intervals.icu relay.',
        source: 'shared/workout/spec.ts and workoutPush.ts',
        strength: 'platform',
      },
      {
        finding:
          'Track-GPS oval fit already aligns two athletes on the same session by time offset, which is the basis for a side-by-side recap.',
        source: 'Track GPS oval fit (internal)',
        strength: 'platform',
      },
    ],
  },
  {
    slug: 'what-if-planner',
    title: 'What-if planner',
    pitch:
      'Drag, skip or add a session and watch projected CTL, TSB and race-day form move before you commit. A digital twin of the plan.',
    body: `## Idea

Athletes keep asking the coach "what happens if I skip Thursday?" or "can I fit a long ride on Saturday?". Today the answer is words. Make it a sandbox: change the week, see the fitness curve and race-day form shift live, then hand the change to the coach as a proposal.

## Sketch

- Plan page gets a "Try changes" mode. Edits are local until applied.
- Projection reuses \`insights/fitness.ts\` (CTL/ATL/TSB) and the in-house load engine for planned sessions' expected load.
- Overlay: projected TSB on race day, hard-day stacking warnings from \`shared/planRules.ts\`, weekly load vs cap.
- "Apply" creates a normal coach proposal card, so undo still works.

## Open questions

- Planned-load accuracy for sessions with no numeric target.
- How far ahead to project (4 weeks vs to the A-race).
`,
    category: 'coaching',
    effort: 'M',
    evidence: [
      {
        finding: 'Fitness series, load engine and plan rules already exist and are shared by the week board, coach policy and move endpoint.',
        source: 'insights/fitness.ts, shared/load, shared/planRules.ts',
        strength: 'platform',
      },
    ],
  },
  {
    slug: 'heat-lab',
    title: 'Race-day heat lab',
    pitch:
      'Pull the race forecast, estimate heat strain, schedule a heat-acclimation block, and adjust pacing and sodium advice for the day.',
    body: `## Idea

Heat is the most common race-day surprise for athletes training in a cooler climate. Give each A-race a heat plan: forecast for race day, a pace/power adjustment, a hydration and sodium note, and, when the gap is big, a 10-14 day acclimation block of hot-bath or sauna and easy-run heat sessions slotted into the plan.

## Sketch

- Race page: forecast (temperature, humidity, dew point) against the athlete's recent training temperatures.
- Output: expected pace/power cost, a sweat-rate prompt, and a taper-friendly acclimation block as a coach draft week.
- Uses each athlete's measured sweat sodium when they have it (it is already a coach note kind).

## Open questions

- Which weather provider; forecast reliability a month out vs a week out.
- How far to go with prescribing pace adjustments vs just flagging the risk.
`,
    category: 'racing',
    effort: 'M',
    evidence: [],
  },
  {
    slug: 'gut-lab',
    title: 'Gut lab: fuel log & gut training',
    pitch:
      'Log carbs per hour on long sessions, track GI trouble, and ramp intake gradually so race-day fuelling is rehearsed, not hoped for.',
    body: `## Idea

Race-day fuelling at 80-90 g of carbohydrate an hour is a trained skill, and most athletes only discover their limit in the race. Capture what they took on each long session and how the gut felt, then show the link to fade late in the session.

## Sketch

- After a long session the debrief asks for grams of carbohydrate per hour and a 1-5 gut comfort score (one tap).
- Chart: carbs/h vs late-session decoupling, so each athlete sees their own limit.
- A gut-training ramp (+10 g/h every other long session) proposed as a coach draft, never a hard prescription.

## Open questions

- Logging friction: can it be a single tap on the debrief card?
- Pull from a nutrition app, or keep it manual in v1?
`,
    category: 'health',
    effort: 'M',
    evidence: [
      {
        finding: 'Debrief rows already store RPE and free text per activity; durability / decoupling is computed per long session.',
        source: 'debrief and durability services',
        strength: 'platform',
      },
    ],
  },
  {
    slug: 'injury-radar',
    title: 'Injury radar',
    pitch:
      'Combine load ramp, run-form drift, HRV and logged niggles into a quiet traffic light that warns before a small problem becomes a lost month.',
    body: `## Idea

Overuse injuries in run-heavy triathlon blocks rarely arrive without warning: load ramps, form degrades at a given pace, HRV and sleep dip, and a niggle gets logged. Each signal is weak alone. Together they can be a useful early warning.

## Sketch

- Inputs: weekly run load ramp, pace-adjusted form metrics (ground contact, vertical oscillation, step length) from the technique service, HRV trend, open injury notes.
- Output: a green / amber / red chip on Home and the coach opening with a specific, kind question ("your contact time is up 6% at easy pace, how are the calves?").
- Amber suggests a lighter run week as a draft. Never diagnoses.

## Open questions

- False-alarm rate: needs a back-test on the athletes we have.
- Tone: nudge, not nag.
`,
    category: 'insights',
    effort: 'L',
    evidence: [
      {
        finding: 'Pace-adjusted run form judging, readiness baseline and the injury note kind all exist; the missing piece is combining them.',
        source: 'technique/, shared/readiness.ts, notebook',
        strength: 'platform',
      },
    ],
  },
  {
    slug: 'season-wrapped',
    title: 'Season wrapped',
    pitch:
      'A shareable, beautifully designed recap of a block or race season: biggest weeks, PRs, the story of the build, written by the coach.',
    body: `## Idea

Athletes love sharing a good block, and every share is a free invitation. Generate a monthly and end-of-season recap: hours, PRs from the records wall, the biggest session, the fitness curve, plus a short coach-written story of what changed.

## Sketch

- Recap card with a public, unlisted link (no health data, athlete controls what is shown).
- Image export for stories and posts.
- Uses records, fitness series, debriefs and the notebook for the narrative.

## Open questions

- Privacy defaults: which numbers are safe to show by default.
`,
    category: 'social',
    effort: 'M',
    evidence: [],
  },
  {
    slug: 'coach-pass',
    title: 'Coach pass',
    pitch:
      'A read-only link for a human coach, physio or doctor: the week, recent load, notes and flagged trends, without giving away the account.',
    body: `## Idea

Several athletes work with a human coach or a physio alongside the app. Today they screenshot things. Give them a revocable, read-only "pass" with an expiry that shows exactly what the athlete picks: plan, recent sessions, load, notebook and any injury history.

## Sketch

- Athlete creates a pass, chooses sections and expiry (7 / 30 / 90 days), can revoke any time.
- The pass page is a clean one-screen summary plus a PDF.
- Optional: the human coach can leave notes that land in the athlete's notebook as an "external coach" note.

## Open questions

- Auth: signed link only, or an account for the coach?
- Audit trail of who opened the pass and when.
`,
    category: 'data',
    effort: 'M',
    evidence: [
      {
        finding: 'The notebook already has an "external coach plan" note kind and the MCP server shows how a third party can read athlete data through scoped tools.',
        source: 'notes and /api/mcp',
        strength: 'platform',
      },
    ],
  },
  // ── Inspired by competing apps ──────────────────────────────────────────────
  {
    slug: 'private-segments',
    title: 'Private segments & friend leaderboards',
    pitch:
      'Tag a climb, a swim lap or a track loop once and see everyone in your circle ranked on it, with each attempt compared to your own history first.',
    body: `## Inspired by

Strava's segments, widely described as the hardest feature in the category to copy. We don't need a global leaderboard, we need a private one that makes training together fun.

## Sketch

- Create a segment from any activity's GPS stream (start, end, sport). The home climb test segment is the first candidate.
- Each attempt is detected automatically on sync from the stored streams, so Garmin-only athletes work too.
- The board is only visible to friends (see "Friends & shared workouts"). Your own history comes first: "3rd best, 4 s off your June effort".
- Conditions note on every attempt (wind, heat, fresh vs fatigued) so it is not just a speed contest. Pair with the durability metrics.

## Open questions

- Matching accuracy on short, noisy GPS segments (the track-GPS oval fit is a starting point).
- Do we allow public segments later, or keep them private by design?
`,
    category: 'social',
    effort: 'L',
    evidence: [
      {
        finding: 'Roundups of endurance apps single out Strava segments as the standout social feature that rivals struggle to replicate.',
        source: '2026 app comparison roundup (vendor blog)',
        url: 'https://www.findyouredge.app/news/best-app-for-endurance-and-strength-training',
        strength: 'commercial',
      },
    ],
  },
  {
    slug: 'sunday-replan',
    title: 'Sunday re-plan',
    pitch:
      'Every Sunday the coach looks at what actually happened, proposes next week, and the athlete accepts it in one tap. Plans that adapt instead of rotting.',
    body: `## Inspired by

Runna, which is consistently described as adjusting the plan week over week from what the watch recorded, and the way TrainerRoad adapts around missed sessions.

## Sketch

- Sunday evening job: for athletes on a rolling plan, run \`fillWeek\` with last week's compliance, load and debrief feedback as context.
- The result lands as a normal draft week on the Plan page plus a short note: what changed and why ("moved the long run, Thursday's session was missed and you're 12% over on load").
- One tap accepts; the athlete can chat to adjust first.
- Never auto-applies. Hard-day stacking and load caps still run through the plan rules.

## Open questions

- Notification channel and timing per timezone.
- What if the athlete has an external human coach?
`,
    category: 'coaching',
    effort: 'M',
    evidence: [
      {
        finding: 'Rolling plans, fillWeek drafts and the accept flow already exist; this adds the scheduled trigger and the "what changed" summary.',
        source: 'services/plan/weekFill.ts, weekDraft.ts',
        strength: 'platform',
      },
      {
        finding: 'Described as building plans from 5K to marathon and adjusting them week over week from watch data.',
        source: '2026 running app roundup (vendor blog)',
        url: 'https://thesunrisedigest.com/move/best-running-apps-2026/',
        strength: 'commercial',
      },
    ],
  },
  {
    slug: 'compliance-scorecard',
    title: 'Plan compliance scorecard',
    pitch:
      'A weekly and block-level view of planned vs done: sessions, hours and load by sport, with the gaps that matter called out.',
    body: `## Inspired by

TrainerRoad and TrainingPeaks both put compliance front and centre: planned vs completed, by week, and over a block. It is the fastest way to answer "is the plan actually working?".

## Sketch

- Per week: sessions done / planned, hours, load vs target, per sport.
- Per block: a compact grid (weeks across, sports down) coloured by compliance, so one missing swim a week for a month is obvious.
- Tap a cell to see why: skipped, moved, replaced, sick (from notes).
- Feeds the Sunday re-plan and the coach's questions.

## Open questions

- A moved session should count as done; a replaced one needs a rule.
- Avoid shaming: sick weeks are excluded, not red.
`,
    category: 'insights',
    effort: 'S',
    evidence: [
      {
        finding: 'Cycling-focused apps are noted for compliance tracking against power-based sessions.',
        source: '2026 coaching app roundup (vendor blog)',
        url: 'https://goodcoach.app/en/best-coaching-apps',
        strength: 'commercial',
      },
      {
        finding: 'Plan merge already knows moved and soft-deleted sessions, and the activity links record what was done against what was planned.',
        source: 'plan-merge.ts, activity_workout_links',
        strength: 'platform',
      },
    ],
  },
  {
    slug: 'recovery-clock',
    title: 'Recovery clock',
    pitch:
      'A simple "ready for hard work in 14 h" countdown after each session, from load, sleep and HRV, so athletes know when to go again.',
    body: `## Inspired by

Garmin's recovery time and training status, which are among the most used numbers on a watch. They are mostly reliable but opaque.

## Sketch

- After each activity, estimate hours until the next hard session is sensible from its load, the athlete's current form (TSB) and last night's sleep / HRV.
- Home shows one line: "Ready for a hard session at 18:00" or "Easy day: HRV is down and last night was short".
- Explainable: tap to see the three inputs. The coach can refer to it.
- Uses the existing readiness baseline. For athletes who track their cycle, uses the phase-aware baseline.

## Open questions

- Calibrating the model against how athletes actually feel (the "how did it feel" RPE).
- Avoiding false precision.
`,
    category: 'health',
    effort: 'M',
    evidence: [
      {
        finding: 'Garmin Connect exposes training load, VO2 max, HRV status and recovery time; testers call these metrics mostly reliable.',
        source: '2026 app comparison roundup (vendor blog)',
        url: 'https://www.findyouredge.app/news/best-app-for-endurance-and-strength-training',
        strength: 'commercial',
      },
      {
        finding: 'Readiness baseline (7-day HRV vs 60-day baseline with a staleness flag) and daily CTL/ATL/TSB already exist.',
        source: 'shared/readiness.ts, insights/fitness.ts',
        strength: 'platform',
      },
    ],
  },
  {
    slug: 'morning-brief',
    title: 'Morning brief',
    pitch:
      'One notification at wake-up: today\'s session, how recovered you are, the weather for it, and one thing to watch. Opens straight into the coach.',
    body: `## Inspired by

Whoop and Oura both built daily habit around a morning score. The lesson is the single, glanceable daily moment, not the score itself.

## Sketch

- Delivered by push or email at the athlete's chosen time, in their timezone.
- Content: today's planned session (with the key target), readiness in a sentence, weather window for outdoor sessions, and one coach line if something is off (a missed session, a niggle).
- "Reply" opens the coach thread with today's context loaded.
- Weekly digest variant on Sunday, paired with the re-plan.

## Open questions

- Push channel: web push, email, or Garmin message?
- Opt-in and quiet hours; avoid anything that feels like a nag.
`,
    category: 'engagement',
    effort: 'M',
    evidence: [
      {
        finding: 'Session, readiness, debrief and coach-thread plumbing exist; delivery channel and scheduler are the new parts.',
        source: 'readiness, plan, coach agent',
        strength: 'platform',
      },
    ],
  },
  {
    slug: 'race-playbook',
    title: 'Race-day playbook',
    pitch:
      'A printable, watch-ready race plan: split targets per leg, a timed fuelling and hydration schedule, transitions, and what to do if things go wrong.',
    body: `## Inspired by

Garmin and Strava's race predictors and pacing tools, and the plan-to-watch flow of Runna. Nobody joins them up for a triathlon, where the plan has to cover three disciplines and the gaps between them.

## Sketch

- Built from the race page, the predictor and the athlete's thresholds: pace/power per leg, expected finish and a range.
- Fuel schedule by the minute with the athlete's own tolerance (from the gut lab) and sweat sodium note.
- "If X then Y" cards: flat, cramping, heat spike, puncture.
- Exports to a one-page PDF and a pushable bike/run workout for the watch.

## Open questions

- How prescriptive to be on bike power vs the athlete's own durability history.
- Course profile data: GPX upload only, or lookup?
`,
    category: 'racing',
    effort: 'M',
    evidence: [
      {
        finding: 'Race pages, a predictor and per-athlete thresholds already exist, plus workout push to the watch.',
        source: 'races/, predictor schema, workoutPush.ts',
        strength: 'platform',
      },
    ],
  },
  {
    slug: 'community-workout-library',
    title: 'Community workout library',
    pitch:
      'Share a workout from the builder, browse others\', and drop one into your plan resolved to your own thresholds.',
    body: `## Inspired by

TrainingPeaks and Zwift workout libraries, and the way athletes trade favourite sessions in group chats.

## Sketch

- "Share" on any workout in the builder: title, sport, purpose, optional note. Stored as a \`WorkoutSpec\`, not text.
- Browse by sport, duration, purpose (threshold, VO2, brick) with ratings from people who completed it.
- "Add to my week" resolves % targets to the athlete's own pace or power, and checks the plan rules.
- Friends-only first; public later with moderation.

## Open questions

- Quality control and a "tried and tested" shelf curated by us.
- Credit and attribution for authors.
`,
    category: 'social',
    effort: 'M',
    evidence: [
      {
        finding: 'The workout builder, golden-tested parser and WorkoutSpec already exist and resolve targets per athlete.',
        source: 'shared/workout/, /workouts builder',
        strength: 'platform',
      },
    ],
  },
  {
    slug: 'strength-mobility-builder',
    title: 'Strength & mobility builder',
    pitch:
      'Short, triathlete-specific strength and prehab sessions with exercise demos, scheduled around the hard days instead of fighting them.',
    body: `## Inspired by

TrainingPeaks' Strength Builder and the hybrid-athlete apps (Fitbod, Edge) that combine endurance with strength. Triathletes know they should lift and rarely do it well.

## Sketch

- A small exercise library with video demos tagged by purpose: injury prevention (calf, hip, glute), swim shoulders, bike posture, run power.
- 20-30 minute templates the coach slots next to easy days, never before a key session.
- Logged by sets, reps and load; feeds the fatigue picture. Feeds the injury radar when something nags.
- Strength already maps to its own sport in the app; this gives it content.

## Open questions

- Licensing or filming the exercise demos.
- Equipment profiles (home, gym, travel).
`,
    category: 'coaching',
    effort: 'L',
    evidence: [
      {
        finding: 'TrainingPeaks added a strength builder; hybrid apps combine endurance and strength in one plan.',
        source: '2026 app comparison roundups (vendor blogs)',
        url: 'https://www.findyouredge.app/news/best-hybrid-workout-apps-2026-comparison',
        strength: 'commercial',
      },
    ],
  },
  {
    slug: 'gear-garage',
    title: 'Gear garage',
    pitch:
      'Track shoe, tyre, chain and wetsuit use from your sessions and get a heads-up before they wear out or need servicing.',
    body: `## Inspired by

Strava's gear tracking, a small feature people rely on, especially for running shoes.

## Sketch

- Add gear with a type, a start date and a limit (km or hours). Default each activity to a "primary" per sport; change in one tap.
- Wear bar per item and a reminder at 80% and 100%. Bike service intervals by hours.
- Per-gear stats: pace and HR in the shoes vs another pair.
- Garmin-imported gear mapped where the device has it.

## Open questions

- Retroactive assignment of history.
- Whether to sync gear from intervals.icu or keep our own.
`,
    category: 'data',
    effort: 'S',
    evidence: [],
  },
  {
    slug: 'bring-your-history',
    title: 'Bring your history',
    pitch:
      'Import past training from Strava exports, Coros, Polar, Suunto and Apple Health so a new athlete\'s coach starts with years of context on day one.',
    body: `## Inspired by

Every competitor has an import wizard. The coach is only as good as the history it has, and our Garmin-first onboarding leaves out athletes on other watches.

## Sketch

- Upload an export archive (Strava, Coros, Polar, Suunto, Apple Health) or drop FIT / TCX / GPX files; reuse the Garmin export import path and the FIT parser.
- Dedupe against anything already synced; recompute load with the in-house engine and past thresholds.
- Wizard shows what was found ("1,240 activities from 2019") before anything is written.
- Later: live sync via those providers' own APIs where their terms allow it.

## Open questions

- API terms: some providers restrict storing and displaying data from their API; file imports avoid this.
- How to handle activities with no HR or power data.
`,
    category: 'data',
    effort: 'L',
    evidence: [
      {
        finding: 'A Garmin export importer, FIT parsing, device-duplicate detection and the load engine already exist.',
        source: 'garmin/exportImport.ts, dedupe.ts, shared/load',
        strength: 'platform',
      },
    ],
  },

  // ── Creative UI ─────────────────────────────────────────────────────────────
  {
    slug: 'season-ridgeline',
    title: 'Season ridgeline',
    pitch:
      'Show the season as a mountain range: each week\'s load is a ridge, races are summits, deloads are valleys. You can see the whole year in one glance.',
    body: `## Idea

A season page full of numbers is accurate but forgettable. Turn it into a landscape athletes recognise: a skyline whose height is weekly load, with flags on the races, snow on the taper and a trail marker for today.

## Sketch

- SVG ridgeline from planned and actual load, planned in a lighter wash and done in solid ink.
- Races as peaks with the countdown; blocks as coloured bands in the sky.
- Tap a ridge for that week; drag to scrub (pairs with the time machine).
- Respects dark mode through the colour tokens; reduced-motion safe.

## Open questions

- Readable on a 390 px phone without becoming a squiggle.
- Accessible alternative: a table view of the same data.
`,
    category: 'ui',
    effort: 'M',
    evidence: [],
  },
  {
    slug: 'time-machine-scrubber',
    title: 'Time machine scrubber',
    pitch:
      'Drag one slider across the year and watch the fitness curve, zones, PRs and the plan replay as they were on that day.',
    body: `## Idea

Seeing how fitness built is the most motivating thing a training app can show, and the hardest to find. A scrubber across the top of Stats and Season replays the athlete's history.

## Sketch

- Global date slider; the page redraws as of that date: CTL / ATL / TSB, thresholds in force (already stored by date), the records wall, the plan as it stood.
- "Play" animates a season in ten seconds, great for sharing.
- Annotations from the notebook pop in: injuries, test results, illness.

## Open questions

- Keeping every chart fast while scrubbing (precomputed series per day).
- The plan "as it stood" needs plan version history we don't keep yet.
`,
    category: 'ui',
    effort: 'L',
    evidence: [
      {
        finding: 'Thresholds are already stored per date (carried forward) and daily CTL/ATL series exist, so most of the data is time-indexed already.',
        source: 'athlete_threshold_history, insights/fitness.ts',
        strength: 'platform',
      },
    ],
  },
  {
    slug: 'race-week-mode',
    title: 'Race-week mode',
    pitch:
      'In the last 7 days before an A-race the whole app reshapes: a countdown, a day-by-day checklist, calmer colours and less data.',
    body: `## Idea

Race week is when athletes over-analyse and under-prepare. The app should quietly change its character: fewer numbers, more reassurance and logistics.

## Sketch

- Home becomes a countdown with today's single most important thing.
- Day-by-day list: taper sessions, carb loading, travel, bike check, bag packing, registration, course recon, sleep targets.
- Data panels collapse by default (no load charts); the coach shifts to a calm tone and answers logistics.
- Forecast and the race-day playbook pinned at the top.

## Open questions

- Per-race packing lists (triathlon vs half vs full, and travel).
- An escape hatch for athletes who want all the numbers.
`,
    category: 'ui',
    effort: 'M',
    evidence: [],
  },
  {
    slug: 'ask-anywhere-bar',
    title: 'Ask-anywhere bar',
    pitch:
      'Press ⌘K from any page and type a question or a command: "move Thursday\'s ride to Friday", "how was my last long run?", "show 2024 bike PRs".',
    body: `## Idea

We already have a command palette for navigation and an in-app coach with real tools. Merge them so the palette handles both: jump to a page, run a quick action, or ask the coach without leaving the page.

## Sketch

- Palette results mix pages and actions with a coach row: "Ask the coach: <your text>".
- Quick answers stream inline in the palette; long ones open the coach thread.
- Plan edits come back as the usual proposal cards, never applied silently.
- Context aware: on an activity page, "this" means that activity.

## Open questions

- Cost: keep the palette on the cheap model and cap rounds.
- Discoverability on mobile where there is no keyboard shortcut.
`,
    category: 'ui',
    effort: 'M',
    evidence: [
      {
        finding: 'A command palette, the streaming coach agent and proposal cards already exist.',
        source: 'CommandPalette.vue, coachAgent/',
        strength: 'platform',
      },
    ],
  },
  {
    slug: 'session-glyphs',
    title: 'Session glyphs',
    pitch:
      'Every session gets a tiny shape that shows its structure at a glance: intervals as bars, a steady ride as a flat line, a brick as two joined blocks.',
    body: `## Idea

Lists of activities and calendars are walls of text. A small glyph per session, drawn from its real structure, lets you read a week like a score. A glance tells you whether it was a sharp interval day or a long easy one.

## Sketch

- Glyph generated from the workout structure (planned) or the stream (done), in sport colours from the tokens.
- Used in the calendar cells, activity lists, the Plan board and the share card.
- Planned vs done shown by outline vs fill so compliance is visible without reading anything.

## Open questions

- Legibility at 24 px.
- Consistent glyphs for unstructured sessions (a steady effort).
`,
    category: 'ui',
    effort: 'S',
    evidence: [
      {
        finding: 'Workout blocks are already derived from workout text and rendered as zone charts in the builder.',
        source: 'shared/workout/blocks.ts, workout components',
        strength: 'platform',
      },
    ],
  },

  // ── Gamification & retention ────────────────────────────────────────────────
  {
    slug: 'consistency-chain',
    title: 'Consistency chain',
    pitch:
      'A weekly streak for showing up to the plan, with automatic freezes for illness, injury and planned rest, so the chain rewards judgement, not stubbornness.',
    body: `## Idea

Daily streaks punish exactly the behaviour a good training plan needs: rest. Strava's approach of weekly cadence with optional freezes fits training much better. Make a chain of weeks where the athlete completed what mattered most in the plan.

## Sketch

- A week counts when the athlete hits at least ~80% of planned load and all key sessions (or a coach-approved swap).
- Sick, injured, taper and deload weeks are **frozen**, not broken. The coach sets the freeze from notes; the athlete can request one.
- Surfaced quietly on Home and in the Sunday re-plan: "11 weeks in a row. Nice."
- Never red, never shame. A broken chain starts "Week 1 again" with no guilt copy.

## Why

Streaks lift retention when the cadence matches the behaviour. The risk is overjustification: if the reward becomes the reason, athletes train through illness. Freezes and judgement-based credit guard against that.

## Open questions

- Does the chain count for athletes with an external human coach plan?
- Threshold tuning per athlete: 80% of what, exactly?
`,
    category: 'engagement',
    effort: 'M',
    evidence: [
      {
        finding: 'Analysis of Strava credits weekly (not daily) streaks with optional freezes as better calibrated to training behaviour than daily streaks that reset after the first miss.',
        source: 'Trophy: Strava gamification case study (vendor blog)',
        url: 'https://trophy.so/blog/strava-gamification-case-study',
        strength: 'commercial',
      },
      {
        finding: 'Warns of the overjustification effect: when the reward becomes the reason to show up, removing it removes the behaviour. Commentary, not a trial.',
        source: 'Sahha: gamification and nudges in health apps (vendor blog)',
        url: 'https://sahha.ai/blog/gamification-behavioral-nudges-health-apps/',
        strength: 'commercial',
      },
      {
        finding: 'A cited meta-analysis of 36 randomised trials reports a small-to-medium effect of gamification on physical activity (g about 0.42). Secondhand figure, original not verified.',
        source: 'FitCraft summary of a 2024 eClinicalMedicine meta-analysis',
        url: 'https://getfitcraft.com/compare/gamified-vs-non-gamified-apps',
        strength: 'weak',
      },
    ],
  },
  {
    slug: 'block-quests',
    title: 'Block quests & milestones',
    pitch:
      'Each training block gets three coach-set quests and a small set of real milestones (first 100 km ride, a CTL peak), earned by doing the work, not collected for taps.',
    body: `## Idea

Badges for everything are noise. A few meaningful goals per block, chosen by the coach for this athlete, give the athlete something specific to aim at between races, and a reason to open the app after a session.

## Sketch

- At the start of a block the coach proposes three quests: one volume, one skill, one test. Example: "Four Z2 swims a week", "Hold pace on the long run, even splits", "Retest CSS".
- Progress is derived from real data (activities, debriefs, tests). No manual ticking.
- Milestones are rare and factual: first 70.3-length day, longest ride, biggest week, new PR (from the records wall).
- Completing a quest shows a short coach note about what it changed.

## Why

There is evidence that gamification helps, but also that more mechanics is not better: one reported study found an inverted-U between feature richness and adherence, and badge complexity predicted burnout. Keep it small and personal.

## Open questions

- Who decides a quest is hit: strict rules or coach judgement?
- Do quests carry across blocks if missed because of illness?
`,
    category: 'engagement',
    effort: 'M',
    evidence: [
      {
        finding: 'A 2025 study reportedly found an inverted-U between gamification feature richness and adherence; badge complexity was linked to "gamification burnout" and abandonment. Reported secondhand.',
        source: 'Sahha: gamification and nudges in health apps (vendor blog)',
        url: 'https://sahha.ai/blog/gamification-behavioral-nudges-health-apps/',
        strength: 'weak',
      },
      {
        finding: 'Strava\'s retention is credited to segment leaderboards, achievements and clubs together, not to any single mechanic.',
        source: 'Trophy: Strava gamification case study (vendor blog)',
        url: 'https://trophy.so/blog/strava-gamification-case-study',
        strength: 'commercial',
      },
      {
        finding: 'Records wall, debriefs, test detection and the notebook already hold the data quests would be computed from.',
        source: 'records/, debrief, thresholds',
        strength: 'platform',
      },
    ],
  },
  {
    slug: 'squad-challenges',
    title: 'Squad challenges',
    pitch:
      'A small group sets a shared weekly or month-long goal, such as a total of hours, climbing or consistent weeks, and wins together instead of competing.',
    body: `## Idea

Competition motivates a few people and discourages many. Cooperative goals (we hit 40 hours together this month) keep the whole group coming back and protect the injured or the beginner from feeling left behind.

## Sketch

- A squad is 2-12 friends. Create a challenge from a short menu: combined hours, combined climbing, "everyone completes their key session", "every member trains 3 days a week".
- One shared progress bar, member contributions shown by hours, never ranked by speed or load.
- Squad feed with milestones and cheers; light, no chat in v1.
- Rest and sick days count towards "everyone checks in", so nobody trains ill to protect the group.

## Open questions

- Balance between fun and pressure for athletes of very different volume.
- Do squads feed the public wall later as a growth loop?
`,
    category: 'engagement',
    effort: 'L',
    evidence: [
      {
        finding: 'Clubs and shared challenges are one of the mechanics credited for Strava\'s retention; no controlled evidence for endurance athletes found.',
        source: 'Trophy: Strava gamification case study (vendor blog)',
        url: 'https://trophy.so/blog/strava-gamification-case-study',
        strength: 'commercial',
      },
    ],
  },
]

async function main() {
  const db = useDb()
  const [admin] = await db.select({ id: schema.user.id }).from(schema.user).where(eq(schema.user.role, 'admin')).limit(1)
  if (!admin) throw new Error('No admin user found to author the seed cards.')

  let added = 0
  for (const s of SEEDS) {
    const { slug, status, ...input } = s
    const res = await db
      .insert(schema.featureIdeas)
      .values({
        slug,
        title: input.title,
        pitch: input.pitch,
        body: input.body,
        category: input.category,
        effort: input.effort ?? null,
        evidence: input.evidence,
        status: status ?? 'idea',
        authorId: admin.id,
      })
      .onConflictDoNothing({ target: schema.featureIdeas.slug })
      .returning({ id: schema.featureIdeas.id })
    if (res.length) added++
    console.log(`${res.length ? 'added  ' : 'exists '} ${slug}`)
  }
  console.log(`Done: ${added} added, ${SEEDS.length - added} already there.`)
  process.exit(0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
