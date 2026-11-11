---
title: "Running power on a watch"
slug: running-power
section: your-data
tldr: Running power is an estimate from your watch's sensors, not a measured force. Use it within one device, and don't compare it with bike power.
level: going-deeper
evidence: C
readMinutes: 2
metrics: [run-power]
related: [running-dynamics, threshold-pace, grade-adjusted-pace]
sources: [cerezuela-espejo-2021, triplan-session-data, minetti-2002, triplan-load]
lastReviewed: 2026-11-09
reviewer: ""
---

## The idea

On a bike, a power meter measures the force on the pedals. Running has no such place to measure, so running "power" is calculated: the watch combines your speed, slope, body weight and sometimes wind and form data into a number in watts.

Its appeal is that it reacts instantly to hills, where pace and heart rate can mislead. Climbing a hill at an easy pace can be hard work, and power shows it.

## What the science says

When researchers tested five running-power systems against oxygen uptake in 12 trained runners, they did not agree with each other. Stryd was the most repeatable, with readings varying by 4.3% or less between tests, and tracked oxygen use best; the other systems, Garmin's included, were less consistent [@cerezuela-espejo-2021]. A number from one device doesn't translate to another.

Grade-adjusted pace tackles the same hill problem from a different angle, using lab measurements of how much running costs on each slope [@minetti-2002]. It's a reasonable stand-in without a power meter [grade: C].

## In your data

TriPlan stores the run power your watch recorded for each lap; intervals.icu doesn't send any. TriPlan's run load uses pace, not power [@triplan-load] [@triplan-session-data].

::your-sessions{kind="run-form"}

## What to do with it

- Pick one device and stick with it. Changing pods or watches resets what your numbers mean.
- Use power for hills and wind, pace for flat ground and races with known distances.
- Never compare running watts with cycling watts. They are different calculations, and running numbers usually come out higher for the same effort.
- Set your weight correctly in the watch; most running power models scale with it.

## Go deeper

- Cerezuela-Espejo and colleagues [@cerezuela-espejo-2021]. Five running-power systems tested side by side.
- Minetti and colleagues [@minetti-2002]. The physiology behind grade-adjusted pace.
