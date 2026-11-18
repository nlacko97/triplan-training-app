---
title: "Grade-adjusted pace"
slug: grade-adjusted-pace
section: your-data
tldr: Grade-adjusted pace converts a hilly run into the flat pace that would have cost the same effort, so hilly and flat runs compare fairly.
level: starter
evidence: B
readMinutes: 2
metrics: [gap]
related: [threshold-pace, running-power, training-load, indoor-vs-outdoor]
sources: [minetti-2002, triplan-load, triplan-session-data]
lastReviewed: 2026-11-09
reviewer: ""
---

## The idea

Running uphill costs more energy per kilometre than running on the flat, so your pace drops for the same effort. Downhill, it costs less, up to a point. Grade-adjusted pace (GAP) corrects for that: it estimates the pace you would have run on flat ground for the same effort.

A run up a mountain at {=7:00}/km might have a GAP of {=5:00}/km. Same effort, fairer number.

## What the science says

Most GAP models trace back to lab measurements of running on slopes. On a treadmill tilted from steep downhill to steep uphill, the energy cost of running was 3.40 J/kg/m on the flat, rose more than five-fold at a +45% slope, and fell to its lowest at a −20% slope before rising again on steeper descents [@minetti-2002]. So in energy terms, every downhill down to about −20% is cheaper than the flat; only steeper descents cost more again [@minetti-2002].

Those numbers come from 10 runners on a treadmill. Real trails add footing, technique and leg damage on long descents, so GAP is a good estimate, not exact [grade: C].

## In your data

TriPlan's run load uses grade-adjusted speed against your threshold, so a hilly run is scored by effort, not raw pace [@triplan-load]. GAP depends on elevation data, which can be wrong; when it is, GAP is too [@triplan-session-data].

::your-sessions{kind="elevation"}

## What to do with it

- Compare hilly runs by GAP, not pace.
- On steep descents, GAP can make you look slow. Running downhill safely is a skill, not a fitness gap.
- On very steep climbs, walking can be faster for the same effort. GAP doesn't tell you when to switch; your breathing does.
- If a flat run shows a big difference between pace and GAP, suspect the elevation data, not your legs.

## Go deeper

- Minetti and colleagues [@minetti-2002]. The lab study behind most grade-adjusted pace.
