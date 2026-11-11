---
title: "Watch and bike computer settings that matter"
slug: watch-settings
section: gear
tldr: "A few settings decide whether your numbers are right: thresholds and max HR, recording rate, auto-pause, pool length and sensor pairing."
level: starter
evidence: C
gradeScale: explainer
readMinutes: 2
metrics: [moving-time, elevation, lthr, max-hr]
related: [moving-time, elevation, chest-strap-vs-optical, power-meters]
sources: [triplan-session-data, triplan-load, gloersen-2018, allen-coggan-2019]
lastReviewed: 2026-11-11
reviewer: ""
---

## The idea

Your watch and bike computer record the data behind almost everything TriPlan shows you. A few settings decide whether those numbers are right, and they're easy to get wrong once and never look at again.

Four things to get right: your thresholds, the recording mode, auto-pause and your sensors.

## What the science says

Training load is scaled to your thresholds. An hour at FTP scores 100, so a wrong FTP skews every number [@allen-coggan-2019]. TriPlan's load uses your thresholds too: bikes use power, then heart rate; runs use pace, then heart rate; swims use heart rate, then pace. A session with no data at all scores a flat 36 per hour [@triplan-load].

GPS has limits. A 1-second wrist GPS watch had horizontal position errors of about 5.29 m and vertical precision of 13.35 m against survey-grade GPS, several times worse than dedicated units [@gloersen-2018]. That's why TriPlan prefers the watch's own total ascent for elevation; intervals.icu's gain over-reads flat runs about 3 times [@triplan-session-data].

Times depend on what you count. TriPlan's paces use moving time, with elapsed time kept separately [@triplan-session-data].

## In your data

How moving and elapsed time compare in your sessions:

::your-sessions{kind="moving"}

## What to do with it

- Set max HR, LTHR, FTP and threshold pace on the watch and keep them in step with TriPlan after every test [grade: C].
- Use 1-second recording if your device offers it, not "smart" recording.
- Auto-pause on for city runs, off for track and trail if it cuts in at slow paces.
- Set the right pool length every time you swim somewhere new.
- Pair your chest strap and power meter, and check they're connected before you start.
- Use a barometric altimeter if you have one, and calibrate it on climbs you know.

## Go deeper

- Gløersen and colleagues [@gloersen-2018]. How accurate sports GPS really is.
