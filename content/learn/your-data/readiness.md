---
title: "Readiness in TriPlan: how it's built"
slug: readiness
section: your-data
tldr: Readiness blends your 7-day HRV and resting heart rate against your own normal with last night's sleep. It's a nudge, not a verdict.
level: starter
evidence: C
readMinutes: 2
metrics: [readiness]
related: [hrv, resting-hr, sleep]
sources: [triplan-readiness, triplan-sleep, plews-2012, plews-2014, bosquet-2008, walsh-2021]
lastReviewed: 2026-11-09
reviewer: ""
---

## The idea

Readiness is TriPlan's morning summary of how recovered you are. It's built from three signals [@triplan-readiness]:

- **HRV (40%)**: your 7-day average against your normal range.
- **Resting heart rate (30%)**: the same comparison, where lower is better.
- **Sleep (30%)**: your watch's sleep score, or the hours you slept against a 7.5-hour target when there's no score [@triplan-sleep].

For HRV and resting heart rate, your normal range comes from the 60 days before the current week, so those parts are about you, not population averages. Sleep is scored on a fixed scale: your watch's sleep score, or hours against 7.5. With every signal sitting exactly on your baseline, readiness reads 65 [@triplan-readiness].

## What the science says

Each part rests on evidence; the blend is TriPlan's own. In a study of two elite triathletes, the rolling 7-day HRV average tracked how training was landing better than single mornings did [@plews-2012], and a few readings a week are enough for a stable average [@plews-2014]. Resting heart rate rose a little during short overload blocks, and not reliably in longer ones [@bosquet-2008]. Sleep matters for performance and health, and how much each athlete needs varies [@walsh-2021].

How much weight each part gets is a sensible design choice, not something a trial has tested [grade: C]. That's why readiness should nudge your decisions, not make them.

## In your data

::your-readiness

## What to do with it

- Use it to choose between options, not to overrule how you feel. Low score, feeling great: do the session and keep an eye on it. High score, feeling awful: trust the feeling.
- Two or three low days in a row matter far more than one.
- If the score says it's based on old data, sync your watch before reading anything into it.
- It can't see stress at work, travel or the start of a cold. You can.

## Go deeper

- Plews and colleagues [@plews-2012]. Why the 7-day trend beats a single morning.
- Walsh and colleagues [@walsh-2021]. The expert consensus on athletes' sleep.
