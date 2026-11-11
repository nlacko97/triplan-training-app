# Knowledge bank ("Learn"): plan

*Draft, 9 Nov 2026.*

**Goal.** The guide Laszlo wished he had in his first months: short, evidence-based, easy to read, and wired into the athlete's own data.

## 1. What makes this different from a blog

Plenty of triathlon explainers exist (TrainingPeaks blog, Trainerroad, YouTube). Most are long, sell something, or never connect to *your* numbers. Four things set this one apart:

1. **Short by design.** Most articles take 2–4 minutes (300–600 words). Each opens with a one-sentence TL;DR, so most people get the point without scrolling.
2. **Evidence badge on every article.** It says how strong the science is, so people learn that "sleep matters" and "train by menstrual phase" are not equally proven.
3. **Your data, inline.** The CTL article draws *your* CTL. The decoupling article shows your last long ride. The HRV article shows your baseline band. Generic advice becomes "this is you".
4. **The app links back.** Every metric label in the app has a one-tap explainer that leads to its article, and the coach cites articles. It is a layer over the app, not a separate site nobody visits.

## 2. Article template

```
---
title: Fitness, fatigue and form
slug: ctl-atl-tsb
section: your-data
tldr: Fitness is your 6-week training average, fatigue your 1-week average, form the gap between them.
level: starter            # starter | going-deeper
evidence: B               # A | B | C | debated (see §3)
readMinutes: 3
metrics: [ctl, atl, tsb, load]        # app metric keys this article explains
related: [training-load, taper, ramp-rate]
sources: [banister-1975, hellard-2006, allen-coggan-2019]
lastReviewed: 2026-11-15
reviewer: ""
---
```

Body sections, always in this order, each one short:

1. **The idea.** Plain language, one analogy at most, no formulas.
2. **What the science says.** Three to five sentences with citation keys. Say where the evidence is thin.
3. **In your data.** A live component (chart or number) with one sentence of interpretation. Hidden when the reader has no data.
4. **What to do with it.** Two to four practical bullets.
5. **Go deeper.** Two or three sources, with one line on why each is worth reading.

**Tone.** Like a friend who is a sports scientist explaining it over coffee.

- Use "you", short sentences, and real numbers with units.
- No hype ("unlock", "secret", "game-changer").
- No hedging soup: state the claim, then say how sure we are.
- Define every term the first time it appears.
- Jargon is allowed once it has been explained, because learning the words is part of the point.

## 3. Evidence grades

| Grade | Means | Typical basis |
|---|---|---|
| **A · Strong** | Experts agree and the effect is consistent | Consensus statements, position stands, meta-analyses of controlled trials |
| **B · Good** | Several controlled studies point the same way, with some gaps | Systematic reviews, multiple RCTs, well-validated models |
| **C · Emerging / practice** | Promising, mechanistic or coach wisdom with little direct trial evidence | Small studies, practitioner consensus, case series |
| **Debated** | Credible experts disagree, or popular belief outruns the data | Conflicting studies, critiques |

**Metric explainers use a second scale** (decided 10 Nov 2026). An article that explains a number the app shows isn't recommending anything, so "several controlled studies" is the wrong yardstick. Its overall grade says how solid the number is as a measure:

| Grade | Means | Typical basis |
|---|---|---|
| **A · Direct** | A direct measurement or a fixed definition, checked against a reference | Validation against lab or criterion measures |
| **B · Validated model** | A well-tested model or estimate, with known limits | Validation studies, long-standing models (impulse-response, critical power) |
| **C · Rule of thumb** | A coaching tool, device estimate or TriPlan design choice with little independent testing | App code, device docs, practitioner books, single studies |
| **Debated** | Experts disagree about what the number means or whether to use it | Conflicting studies, critiques |

The badge reads "Measure B" instead of "Evidence B". Claim-level grades inside an explainer stay on the evidence scale.

Every claim inside an article can carry its own grade when it differs from the article's grade. For example, the article on carbs per hour is A overall, but the 120 g/h claim within it is B/C.

## 4. Content map: 9 sections, about 110 articles

★ marks the **first 30**: the ones that explain what the app shows, plus what a newcomer needs before a first race.

### 4.1 Start here (Triathlon 101)
- ★ How training works: stress + recovery = adaptation
- ★ The intensity zones, explained once (HR, power, pace, RPE side by side)
- ★ What a normal training week looks like (age-grouper, 6–10 h)
- ★ How to read TriPlan in 5 minutes
- Why easy should feel easy
- Sprint to Ironman: what each distance asks of you
- Your first season: a realistic plan
- Glossary (auto-generated from article front-matter)

### 4.2 Your data explained (one article per metric the app shows)
- ★ Training load (TSS, HR load, pace load): three models, one number
- ★ Fitness, fatigue and form (CTL / ATL / TSB)
- ★ Ramp rate: how fast is too fast
- ★ FTP, and how to find yours
- ★ Threshold pace and critical speed (run)
- ★ CSS (swim)
- ★ Threshold heart rate and HR zones
- ★ Normalized power, IF and VI
- ★ Decoupling and durability
- ★ Efficiency factor: speed or watts per heartbeat
- ★ HRV (rMSSD): what it is, why the 7-day trend beats a single morning
- ★ Resting heart rate
- ★ Readiness in TriPlan: how it is built
- ★ Sleep: duration, score, stages, and what is reliable from a watch
- Watch VO2max: what it estimates and how accurate it is
- Garmin Training Effect, Body Battery and stress (Firstbeat models)
- Running dynamics: cadence, ground contact, vertical oscillation and ratio, L/R balance
- Running power on a watch
- Swim metrics: SWOLF, strokes per length, distance per stroke
- Grade-adjusted pace
- Polarization index and intensity distribution
- Power and pace curves (mean-max)
- Elevation: why three sources disagree
- Moving time vs elapsed time
- Session RPE
- Personal records in TriPlan: how they are cleaned

### 4.3 Training methodology
- ★ Intensity distribution: polarized, pyramidal, threshold
- ★ Periodization: base, build, peak, taper
- ★ Consistency beats heroics
- ★ The long ride and the long run
- Bricks: why, and how often
- ★ Testing: when, which test, how to read it
- Deload weeks
- Strength training for endurance athletes
- Training with power vs HR vs pace vs feel
- Swim technique before swim fitness
- Cadence (bike and run)
- Hills, and indoor vs outdoor riding
- Missed sessions: what to do (and what not to do)
- Coming back after illness
- Doubles and stacking
- Training as a couple or group (pace mismatch)

### 4.4 Recovery and health
- ★ Sleep is the best legal performance enhancer
- ★ HRV-guided training: does it work?
- Overreaching vs overtraining
- ★ Training when sick: the "above the neck" rule
- ★ Energy availability and REDs
- Iron, ferritin and which blood tests matter
- Common triathlon overuse injuries and early signs
- The menstrual cycle and training: what is known (and isn't)
- Alcohol, caffeine and recovery
- Recovery tools: what helps (ice baths, compression, massage)
- Ageing and endurance

### 4.5 Nutrition and fuelling
- ★ Fuel for the work required (daily carbohydrate periodization)
- ★ Carbs per hour: 60, 90, 120 g
- ★ Gut training
- ★ Hydration and sodium: sweat rate, sweat sodium, and why cramps are usually not salt
- Protein: how much and when
- Carb loading
- Caffeine: dose and timing
- Supplements with real evidence (and the rest)
- Race-week eating
- GI trouble on race day
- Fasted training and low-carb: what the research says

### 4.6 Racing
- ★ Pacing each discipline (sprint → Ironman)
- ★ Building a race-day fuel plan
- ★ Taper: how much to cut, and for how long
- Open-water skills: sighting, drafting, wetsuits
- Transitions
- Racing in heat (and heat acclimation)
- Predicting your race time (and why predictions miss)
- A, B and C races
- After the race: recovery and the post-race dip
- Choosing a first 70.3 or Ironman

### 4.7 The mental side
- ★ Perception of effort: why the brain sets the limit
- Self-talk that works
- Mental fatigue and performance
- Race nerves
- Bad races and how to learn from them
- Motivation, habits and identity
- Balancing training with work, family and a partner who trains

### 4.8 Gear (short and practical)
- Power meters, and why calibration matters
- Chest strap vs optical HR
- Watch and bike computer settings that matter
- Bike fit and aero position (CdA in plain words)
- Super shoes: the evidence

### 4.9 Myths and debates
- "Lactic acid makes you sore"
- "The fat-burning zone"
- "Acute:chronic ratio predicts injury"
- "Cramps = salt"
- "The 10% rule"
- "Static stretching prevents injury"
- "Junk miles"
- "You can't trust your watch's VO2max" (partly true)

## 5. Where the information comes from

### Source hierarchy (use the highest tier that answers the question)

**Tier 1: consensus statements and position stands.** The backbone; cite these first.

- Meeusen et al. 2013: ECSS/ACSM consensus on overtraining syndrome (*MSSE*)
- Mountjoy et al. 2023: IOC consensus on REDs (*BJSM*)
- Thomas, Erdman, Burke 2016: ACSM/AND/DC "Nutrition and Athletic Performance" (*MSSE*)
- Maughan et al. 2018: IOC consensus on dietary supplements (*BJSM*)
- Guest et al. 2021: ISSN position stand on caffeine (*JISSN*)
- Jäger et al. 2017: ISSN position stand on protein; Kerksick et al. 2017: nutrient timing
- Racinais et al. 2015: consensus on training and competing in the heat (*BJSM*)
- Walsh et al. 2021: "Sleep and the athlete" expert consensus (*BJSM*)
- Hew-Butler et al. 2015: exercise-associated hyponatremia consensus (*CJSM*)
- Sawka et al. 2007: ACSM position stand on exercise and fluid replacement

**Tier 2: systematic reviews, meta-analyses and key reviews**

- Intensity distribution:
  - Seiler 2010 (*IJSPP*)
  - Stöggl & Sperlich 2014 (*Front Physiol*)
  - Rosenblat et al. 2019 meta-analysis (*JSCR*)
  - Casado et al. 2022 on elite distance runners (*IJSPP*)
- Taper: Bosquet et al. 2007 meta-analysis (*MSSE*); Mujika & Padilla 2003
- Load models:
  - Banister et al. 1975
  - Hellard et al. 2006, on the limits of the Banister model
  - Foster et al. 2001, session RPE
  - Halson 2014, monitoring load and fatigue (*Sports Med*)
  - Impellizzeri et al. 2020, ACWR critique (*IJSPP*)
- Critical power and speed: Jones & Vanhatalo 2017 (*Sports Med*); Poole et al. 2016 (*MSSE*); Wakayoshi et al. 1992, swim critical velocity
- Durability: Maunder et al. 2021 (*Sports Med*); Jones 2024, "the fourth dimension" (*J Physiol*)
- HRV: Plews et al. 2013 (*Sports Med*); Kiviniemi et al. 2007, HRV-guided training
- Strength: Rønnestad & Mujika 2014; Beattie et al. 2014 (*Sports Med*)
- Fuelling:
  - Jeukendrup 2014, personalised carbohydrate intake (*Sports Med*)
  - Burke et al. 2011
  - Impey et al. 2018, "fuel for the work required"
  - Costa et al. 2017, gut training
  - Podlogar et al. 2022, 120 g/h
- Cramps: Schwellnus 2009 (*BJSM*)
- Running form: Heiderscheit et al. 2011, step rate; Barnes & Kilding 2015 and Moore 2016, running economy
- Heat: Périard, Eijsvogels & Daanen 2021 (*Physiol Rev*)
- Menstrual cycle: McNulty et al. 2020 meta-analysis (*Sports Med*)
- Recovery: Dupuy et al. 2018 meta-analysis; Roberts et al. 2015, cold water immersion blunting adaptation
- Sleep: Mah et al. 2011, sleep extension
- Mind:
  - McCormick, Meijen & Marcora 2015
  - Marcora & Staiano 2010
  - Blanchfield et al. 2014, self-talk
  - Van Cutsem et al. 2017, mental fatigue

**Tier 3: books by practitioner-scientists** (for structure and good analogies; check their claims against tiers 1–2)

- Allen & Coggan, *Training and Racing with a Power Meter* (3rd ed.): TSS, NP and IF definitions
- Daniels, *Daniels' Running Formula*: VDOT and run paces
- Friel, *The Triathlete's Training Bible*
- Fitzgerald & Warden, *80/20 Triathlon*
- Magness, *The Science of Running*
- Hutchinson, *Endure*: the mind and perception of effort, very readable

**Tier 4: trusted ongoing sources** (for topic ideas and to stay current, not as citations)

- Podcasts: *That Triathlon Show* (Mikael Eriksson); *Fast Talk* (Trevor Connor); *Sigma Nutrition*; *Inside Exercise* (Glenn McConell)
- Writers and educators: Asker Jeukendrup's mysportscience.com; Alex Hutchinson's Sweat Science column; Stephen Seiler's recorded talks

**Metric definitions** (for "your data explained")

- intervals.icu docs and forum: load models, eFTP, decoupling
- Firstbeat Analytics white papers: Training Effect, Body Battery, VO2max estimation
- TrainingPeaks' TSS/hrTSS definitions
- TriPlan's own code and docs (`shared/load`, `shared/readiness.ts`, `server/services/technique/`). These articles must describe exactly what the app computes, so write them from the code.

**Search tools**

- PubMed, Google Scholar and Semantic Scholar
- Consensus and Elicit, to find meta-analyses fast
- The `deep-research` skill, for first-pass literature sweeps per topic

**Don't use as evidence**

- Brand blogs selling the product they discuss. Precision Fuel & Hydration and Maurten are useful for practice, but cite the underlying studies, not them.
- Single small studies as a headline
- Influencer claims
- Anything we can't link to a primary source

### Topic priority from real questions

Laszlo's 81 analyses in `tmp/analyses/` and the coach threads are a ready-made list of what a real athlete needs to understand: thresholds, max HR, taper checks, carb loading, heat plans, race-day GI, CSS/lactate, run threshold estimates, form, and load vs recovery.

Mine the coach threads every quarter: the questions people ask most are the next articles to write.

## 6. Writing pipeline (AI-assisted, evidence-checked, human-approved)

1. **Brief** (5 min). Question, audience level, the 3–5 claims the article must make, and the metric keys it explains.
2. **Research.** Collect tier 1–2 sources into `content/learn/_sources.yaml`: key, full citation, DOI or URL, and a 2–3 line note of what it actually found.
3. **Draft.** Claude writes against the template, using only the source notes. Every factual sentence carries a `[@key]`.
4. **Automated checks** (script plus CI unit test):
   - Every `[@key]` exists, and every DOI resolves.
   - Every number in the article appears in the cited source notes. This is the same idea as Wrapped's `unsupportedNumbers`.
   - Word count is within limits; TL;DR is ≤ 25 words.
   - Every metric key and related slug resolves.
5. **Claim review.** A second model pass compares each claim with its source note and flags anything that overreaches. Built: `server/scripts/learn-claims.ts` (claims from `shared/learn/claims.ts`, verdicts supported / advice / needs_source / overreach / contradicted, plus a check on the article's overall grade).
6. **Human review.** Laszlo reads for clarity as a newcomer would.
   - Health and nutrition articles (REDs, iron, illness, hyponatremia, supplements) also get a qualified reviewer: a sports dietitian, sports physician or exercise physiologist, paid per batch.
   - Record the reviewer's name in front-matter, and show "reviewed by …" on the page.
7. **Publish.** Re-review every article yearly (`lastReviewed`), and sooner when a new consensus statement appears.

**Rules**

- Original writing only: summarise, don't copy text or figures from papers or books.
- Health articles carry a short "not medical advice; see a doctor if …" line with concrete red flags.

## 7. How it lives in the app

**Content storage**

Use Markdown in the repo, `content/learn/<section>/<slug>.md`, so changes go through git and review. Render with **@nuxt/content v3**:

- MDC lets articles embed live Vue components, e.g. `::your-ctl-chart` or `::your-hrv-band`.
- Collections are typed with zod front-matter.
- Search is built in.

The fallback is `marked` (already a dependency) plus a small component-token parser, if Nuxt Content clashes with the setup.

**Pages**

- `/learn` hub:
  - the "Start here" path
  - the 9 sections as cards
  - search
  - "explains numbers you have" (articles whose `metrics` you have data for)
- `/learn/[slug]`:
  - TL;DR card, evidence badge, read time
  - the body, with an "In your data" block (owner-only, hidden when there's no data)
  - sources accordion, related articles, and "Was this useful?"

**In-app hooks** (this is where most of the value is)

- **`<MetricTerm k="tsb">TSB</MetricTerm>`** on every metric label: tap or hover shows a one-line definition, the TL;DR, and "Read more →".
  - Definitions live in `shared/learn/glossary.ts`, keyed by metric id.
  - A unit test checks that every glossary entry points to a published article.
- Insight cards, the activity verdict, readiness and Technique rows get a small "Why?" link to the matching article.
- **Coach.**
  - Add a read-only coach tool, `search_learn(query)`, that returns slug, title and TL;DR, so the coach answers consistently with the articles and links them.
  - Expose it in `/api/mcp` too.
  - Run `coach-eval.ts --yes` after adding it.
- **Morning brief and push.** An optional "one idea a day" line for the first 30 days after sign-up (the Start here path), which fits the opt-in brief.
- **Onboarding.** Finish with "New to this? Start with these 5" (training stress, zones, load, CTL, HRV).

**Privacy and sharing**

- Articles themselves are public: no login needed, and fine for search engines. They double as a way for new athletes to find the app.
- The "In your data" blocks render only for the signed-in owner, and never show up in friend views or shared links.

## 8. Phases

| Phase | Scope | Output |
|---|---|---|
| **0 · Foundations** (≈1 week) | Template, tone guide, evidence rubric, `_sources.yaml`, the check script, Nuxt Content setup, `/learn` + `/learn/[slug]`, `<MetricTerm>` | Three pilot articles: CTL/ATL/TSB, HRV, Carbs per hour. Read them and adjust the tone before scaling. |
| **1 · Your data explained** | The ★ articles in 4.2 (~14), then the rest of 4.2 | Every metric label in the app has an explainer, which ties straight into the data-understanding work |
| **2 · Start here + methodology + fuelling** | ★ in 4.1, 4.3, 4.5 | Start here path, glossary, onboarding hook |
| **3 · Recovery, racing, mind** | ★ in 4.4, 4.6, 4.7, plus paid expert review of health articles | Coach `search_learn` tool, morning-brief "idea a day" |
| **4 · Breadth** | Remaining articles, myths, gear; yearly review cycle | Public pages for search engines |

Rough cost: about 1–2 hours per article including review with this pipeline, about 50–60 hours for the first 30. The model cost is small, and the expert review is the main external cost.

**How to tell it's working**

- Share of metric labels with an explainer (target 100%)
- Explainer opens per week
- Article "useful" rate
- Share of coach answers that link an article
- Completion rate of the Start here path

## 9. Pilot article (tone and format sample)

> **Fitness, fatigue and form**
> *TL;DR: Fitness is your 6-week training average, fatigue your 1-week average, and form is the gap between them.* · Evidence **B** · 3 min
>
> **The idea.** Every session gives you two things at once: a little fitness and a lot of fatigue. Fatigue fades in days; fitness fades over weeks. TriPlan tracks both as rolling averages of your daily training load:
>
> - **Fitness (CTL)** covers about the last 42 days.
> - **Fatigue (ATL)** covers the last 7.
> - **Form (TSB)** is yesterday's fitness minus yesterday's fatigue.
>
> In a hard week, fatigue rises faster than fitness, so form goes negative. That's normal: it's what building feels like. Rest a few days and fatigue drops faster than fitness, so form turns positive. That's what a taper is for.
>
> **What the science says.** This is the impulse-response idea Banister proposed in 1975 [@banister-1975], simplified by Coggan into the Performance Management Chart [@allen-coggan-2019]. Across groups of athletes, it describes the rise and fall of performance well. For one person on one day, its predictions are loose: when researchers fitted it to individual swimmers, it tracked the trend but missed many day-to-day results [@hellard-2006]. Treat it as a fuel gauge, not a forecast.
>
> **In your data.** *[Your CTL / ATL / TSB, last 12 weeks, with the shaded "productive" band]* Your fitness is 84, fatigue 85, form −1: steady training at a load your body is used to.
>
> **What to do with it.**
> - In a build, form between about −10 and −30 is typical. Spending many days below −30 is when people get ill or flat.
> - For a key race, aim to arrive with form clearly positive. How far depends on the distance and on you, so learn your own number from past races.
> - Fitness rising 3–7 points a week is a common, sustainable ramp. This is coach practice, not a trial result (grade C).
> - The number is only as good as your thresholds. A wrong FTP or threshold pace makes every load wrong.
>
> **Go deeper.** Allen & Coggan, *Training and Racing with a Power Meter*, ch. on the PMC (the original explanation). Hellard et al. 2006 (why not to over-trust it).

The pilot's own numbers (84 / 85 / −1) come from Laszlo's live data. In the app, that sentence is generated, not hand-written.
