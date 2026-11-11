---
title: "Elevation: why three sources disagree"
slug: elevation
section: your-data
tldr: GPS, maps and your watch's barometer each measure climbing differently. TriPlan trusts your watch's own total, because the others can over-read badly.
level: going-deeper
evidence: C
readMinutes: 2
metrics: [elevation]
related: [grade-adjusted-pace]
sources: [triplan-session-data, minetti-2002]
lastReviewed: 2026-11-09
reviewer: ""
---

## The idea

Elevation gain is the total climbing in a session, summed from every rise. It sounds simple, but it's surprisingly hard to measure, and different sources often disagree by a lot on the same run.

- **Your watch's barometer** senses air pressure, which drops as you climb. It's smooth and usually the most reliable on the move.
- **GPS altitude** is much noisier than GPS position. Small jitters, summed over a long session, add up to climbing that never happened.
- **Map data** looks up your track on a terrain model. It's good on open roads and poor near cliffs, bridges and tall buildings.

## What the science says

We found little independent research on how accurate consumer elevation gain is, so this rests on TriPlan's own comparisons [grade: C]. On flat runs, intervals.icu's elevation gain over-reads by about 3 times against the watch's own total ascent [@triplan-session-data].

Elevation errors matter beyond bragging rights. Grade-adjusted pace leans on slope, and the cost of running changes steeply with gradient, so wrong elevation means a wrong adjusted pace [@minetti-2002].

## In your data

::your-sessions{kind="elevation"}

## What to do with it

- Trust the watch number TriPlan shows. When it lists another source alongside, that's for reference.
- Calibrate your watch's altimeter at a known height if it lets you, especially before mountain races.
- Wind and weather fronts change air pressure too, so a barometer can drift on a very long day.
- On a flat course, a big climbing number is a measurement problem, not a hidden hill.
- Comparing a route with a friend? Expect different totals from different devices, even when you rode side by side.

## Go deeper

- Minetti and colleagues [@minetti-2002]. Why slope changes the cost of running so much.
