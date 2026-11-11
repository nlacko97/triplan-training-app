# Learn: Phase 4 plan and open to-dos

*10 Nov 2026. Follows `docs/plans/knowledge-bank.md` (the master plan). Phases 0–3 are done: 47 articles, every ★ article written.*

## Where things stand

| Area | State |
|---|---|
| Articles | 101 published, Phase 4 complete (11 Nov): Start here 7, Your data 26, Methodology 16, Recovery 11, Nutrition 11, Racing 10, Mind 7, Myths 8, Gear 5. Every Mind article cites at least one book (Endure, How Bad Do You Want It?, The Brave Athlete, Atomic Habits, Peak Performance) alongside the research. |
| Checks | `learn-check` (rules, numbers in notes, DOIs with `--doi`) and the claim review `learn-claims.ts` (gpt-6-sol, ~$0.02/article, cached). First full pass on 10 Nov fixed ~60 claims, including 7 real errors. |
| Grades | Two scales since 10 Nov: Evidence (research articles) and Measure (metric explainers, `your-data`). |
| In-app hooks | `MetricTerm` on ~18 screens; "Why?" links (`LearnWhy`) on the activity insight cards, the session verdict, readiness (plan focus + recovery advice), the Technique rows and the load gauge; coach `search_learn`; morning-brief "One idea"; onboarding "Start with these 5". |
| Measurement | `learn_feedback` ("Was this useful?", latest answer per athlete) and `learn_events` (`term_open`, `article_view`, one row per athlete/ref/day), migration 0023. Signed-in readers only. |
| Expert review | 34 articles carry `pending expert review`, each with `reviewBy` (which expert) and `reviewWhy` (what they must check), both shown on the page. Readers see it: an "Awaiting expert review" banner under the article header (`LearnReviewPending`) and a "Review" tag in every article list (`ApiLearnArticleCard.pendingReview`). Both disappear when a reviewer's name replaces the placeholder. |
| Committed? | No. Everything above is in the uncommitted working tree with ~260 other files. |

## Laszlo's to-do list

1. **Decide the commit.** One snapshot commit on a branch (Claude can do it), or split it yourself by feature. Migration `0023_learn_measurement.sql` must ship with the Learn code.
2. **Tone read-through (≈30 min).** Read these as a newcomer would and jot what to change (sentences you'd cut, words that feel off, anything too long):
   - `/learn/ctl-atl-tsb`
   - `/learn/hrv`
   - `/learn/carbs-per-hour`
   - `/learn/reading-triplan`
   - `/learn/intensity-distribution`

   Claude then applies the pattern across all 101 and re-checks the claims in a Claude session (`learn-claims-dump.ts`).
3. **Book an expert reviewer.** A sports dietitian, sports physician or exercise physiologist, paid per batch. Batch 1 = the 11 pending articles:
   - **Nutrition:** carbs per hour, fuel for the work, gut training, hydration and sodium, race fuel plan.
   - **Recovery:** energy availability, HRV-guided training, sleep and performance, training when sick.
   - **Your data:** HRV, resting HR, sleep.

   Ask them to check the `::medical-note` red flags too. Put their name in `reviewer:` once they sign off.

   **Batch 3 (added later on 11 Nov, needs a sport psychologist):** race nerves, bad races, balancing training with life; plus open-water skills (physician) and fasted training (dietitian).

   **Batch 2 (added 11 Nov, 18 more):** overreaching, coming back after illness, racing in the heat, after the race, carb loading, race-week eating, gut trouble, caffeine, protein, supplements, iron and blood tests, overuse injuries, the menstrual cycle, alcohol/caffeine and recovery, recovery tools, ageing and endurance, and the cramps myth. `grep -l "pending expert review" content/learn/*/*.md` lists all 29.
4. ~~Validation sources for the Measure-B explainers~~ Done 11 Nov: Wallace 2014 and Sanders 2017 (fitness–fatigue model and load scores vs real fitness/performance), Borszcz 2019 and Wong 2022 (FTP vs lab threshold), Dekerle 2005 (CSS vs MLSS), Plews 2017 and Stone 2021 (HRV and resting HR vs ECG). Grade-adjusted pace has no independent validation study; it stays on Minetti's lab model. Grades unchanged (still Measure B: validated, with known limits).
5. ~~Approve the Phase 4 batch order~~ Done: all six batches written 11 Nov, Myths and Gear included.
6. **Look at the new UI once** on your phone:
   - the "Measure B · Validated model" badge on `/learn/ctl-atl-tsb`
   - the grade tables at the bottom of `/learn`
   - the "Why?" links on an activity page, the Plan readiness block and `/technique`
7. **Optional:** skim `tmp/learn-claims/2026-11-10-13-02/report.md` (explainers) and `tmp/learn-claims/2026-11-10-12-51/report.md` (all) for flags you think are worth acting on. Most leftovers are pedantic.

## Phase 4: the remaining 54 articles

### Per-article pipeline (unchanged, now fully tooled)

1. Brief: the question, level, 3–5 claims, metric keys.
2. Sources into `_sources.yaml` (tier 1–2 first; `note` = what it actually found, with every number the article will use).
3. Draft against the five-section template; every factual sentence cites.
4. `npx tsx server/scripts/learn-check.ts --doi`.
5. Claim review in a Claude session: `npx tsx server/scripts/learn-claims-dump.ts --only <slugs>`, judged with the `learn-claims.ts` rubric. Never on OpenAI credits. Fix flags by hand.
6. Add to `TOPIC_GROUPS` (`shared/learn/topics.ts`); link `related`; add or point glossary entries.
7. Health/nutrition: `::medical-note` + `reviewer: pending expert review`.

Cost: ~$0.05 of model time per article (review plus one re-run). Writing is the real cost: ~6–8 articles per session.

### Batch order

Batches 2–5 claim review: `tmp/learn-claims/2026-11-11-10-57/` (first pass, 112 flags incl. 2 real contradictions, all fixed by hand) and `2026-11-11-11-01/` (second pass; leftovers are framing sentences and medical notes for the expert). Grades were lowered where the review was right (fat-burning, cramps, junk miles, GI, protein, race week, alcohol, menstrual cycle, ageing → C) and stretching raised to A.

**Batch 1: what the coach threads ask most (8). DONE 11 Nov.** Slugs: `overreaching`, `coming-back-after-illness`, `missed-sessions`, `deload-weeks`, `bricks`, `easy-should-feel-easy`, `strength-training`, `racing-in-heat`. 21 new sources (abstracts checked on PubMed), all DOIs resolve, claim review run twice (report `tmp/learn-claims/2026-11-11-10-24/`; leftovers are framing sentences and the heat `::medical-note`, which is for the expert). Methodology now has three named groups. `soreness` glossary entry now links `overreaching`. Expert batch 2 gains `overreaching`, `coming-back-after-illness` and `racing-in-heat` (all `pending expert review`).
- Overreaching vs overtraining (recovery; also gives the `soreness` glossary entry its article)
- Coming back after illness (methodology)
- Missed sessions: what to do (methodology)
- Deload weeks (methodology)
- Bricks: why and how often (methodology)
- Why easy should feel easy (start-here)
- Strength training for endurance athletes (methodology)
- Racing in heat and heat acclimation (racing)

**Batch 2: race build-up and fuelling (8). DONE 11 Nov.** Slugs: `carb-loading`, `race-week-eating`, `gi-trouble`, `caffeine`, `protein`, `predicting-race-time`, `abc-races`, `after-the-race`.
- Carb loading (nutrition)
- Race-week eating (nutrition)
- GI trouble on race day (nutrition)
- Caffeine: dose and timing (nutrition)
- Protein: how much and when (nutrition)
- Predicting your race time (racing)
- A, B and C races (racing)
- After the race: recovery and the post-race dip (racing)

**Batch 3: health (7). DONE 11 Nov, all pending expert review.** Slugs: `iron-and-blood-tests`, `overuse-injuries`, `menstrual-cycle`, `alcohol-caffeine-recovery`, `recovery-tools`, `supplements` (nutrition), `ageing-and-endurance`.
- Iron, ferritin and which blood tests matter
- Common overuse injuries and early signs
- The menstrual cycle and training
- Alcohol, caffeine and recovery
- Recovery tools: what helps
- Supplements with real evidence
- Ageing and endurance

**Batch 4: Myths and debates (8). DONE 11 Nov.** Slugs: `lactic-acid-soreness`, `fat-burning-zone`, `load-ratio-injury`, `cramps-and-salt`, `ten-percent-rule`, `stretching-injury`, `junk-miles`, `watch-vo2max-trust`. Each opens with a `::myth{verdict="true|partly|false|debated"}` block (the quoted claim, then a one-line verdict; `LearnMyth`, `MYTH_VERDICTS`); `learn-check` requires it in the `myths` section, and `learn-claims` skips the quoted claim so it isn't judged as the article's own assertion.
- "Lactic acid makes you sore"
- "The fat-burning zone"
- "Acute:chronic ratio predicts injury" (ties to the load dial's no-injury-risk wording)
- "Cramps = salt" (can lean on hydration-sodium)
- "The 10% rule"
- "Static stretching prevents injury"
- "Junk miles"
- "You can't trust your watch's VO2max" (links watch-vo2max)



**Batch 5: Gear (5). DONE 11 Nov.** Slugs: `power-meters`, `chest-strap-vs-optical`, `watch-settings` (Measure scale), `bike-fit-aero`, `super-shoes` (Evidence scale).
- Power meters, and why calibration matters
- Chest strap vs optical HR
- Watch and bike computer settings that matter
- Bike fit and aero position (CdA in plain words)
- Super shoes: the evidence

**Batch 6: the rest (18). DONE 11 Nov.** Mind: `self-talk`, `mental-fatigue`, `race-nerves`, `bad-races`, `motivation-and-habits`, `balancing-training-life` (+ books added to `perception-of-effort`). Methodology: `power-hr-pace-feel`, `swim-technique-first`, `cadence`, `indoor-vs-outdoor`, `doubles-and-stacking`, `training-together`. Start here: `triathlon-distances`, `first-season`. Racing: `open-water-skills`, `transitions`, `choosing-first-long-race`. Nutrition: `fasted-and-low-carb`. **Claim review done by Claude in-session (no API)**, because the OpenAI account ran out of credits: same rubric as `learn-claims.ts`, claims printed next to their source notes with `npx tsx server/scripts/learn-claims-dump.ts --only … | --section …` (free). 0 contradicted, 33 sentences fixed, 1 source note corrected (burke-2017). Report: `tmp/learn-claims/2026-11-11-claude/report.md`.
- **Mind:** self-talk, mental fatigue, race nerves, bad races, motivation and habits, balancing training with life.
- **Methodology:** power vs HR vs pace vs feel, swim technique before fitness, cadence, hills and indoor vs outdoor, doubles and stacking, training as a couple or group.
- **Start here:** sprint to Ironman distances, your first season.
- **Racing:** open-water skills, transitions, choosing a first 70.3 or Ironman.
- **Nutrition:** fasted training and low-carb.

### Phase 4 infrastructure (alongside the batches)

- **Public pages for search engines:** a `/sitemap.xml` server route listing `/learn`, every published article and topic page (none exists today), `robots.txt`, canonical URLs, and per-article OG images (the postcard/Wrapped `renderPng` pattern could make them).
- **Read the measurements** (Start-here completion is now measurable server-side: reads are `article_view` rows since the per-user progress fix): a small admin view (or a script) answering the plan's success measures:
  - explainer opens per week (`learn_events` where `kind = 'term_open'`)
  - useful rate per article (`learn_feedback`)
  - share of coach answers that call `search_learn` (`coach_messages` tool calls)
  - Start-here completion (it lives in readers' browsers today; move it to `learn_events` if it matters)

### Quick queries until there's an admin view

```sql
-- Useful rate per article
select slug, count(*) filter (where useful) as yes, count(*) as answers from learn_feedback group by slug order by answers desc;
-- Explainer opens per week
select date_trunc('week', day) as week, kind, count(*) from learn_events group by 1, 2 order by 1 desc, 2;
```
