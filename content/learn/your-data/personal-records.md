---
title: "Personal records in TriPlan: how they're cleaned"
slug: personal-records
section: your-data
tldr: A record only counts if it's real. TriPlan rebuilds your bests from raw data and drops sensor and GPS glitches first.
level: starter
evidence: C
readMinutes: 2
metrics: [personal-records]
related: [power-curves, css]
sources: [triplan-records, pinot-2011]
lastReviewed: 2026-11-09
reviewer: ""
---

## The idea

Your Records page keeps your best efforts: power for set durations on the bike, times for set distances running and swimming, and a few volume and fitness milestones. It's motivating, and it's also a training tool: your bests describe what you can actually do.

That only works if every record is real. Raw data is full of traps. A power meter spikes when you hit a pothole. GPS jumps across a building and invents a {=2}-minute kilometre. A missed wall push-off makes a pool length look impossibly fast.

## What the science says

This is data cleaning, not physiology, so it rests on TriPlan's own rules [grade: C]:

- Bike power bests are recalculated from your power streams, because intervals.icu's curves round down to whole watts [@triplan-records].
- Swim bests that beat your CSS by more than 35 s per 100 m on a 100 m effort, or 25 s on longer ones, are rejected as pool-length glitches [@triplan-records].

Why bother? Because in elite cyclists a clean set of bests formed a smooth curve that described each rider's strengths, and a single glitch can bend yours out of shape [@pinot-2011].

## In your data

::your-records{category="run"}

## What to do with it

- If a record looks too good to be true, open the activity and check. Glitches that slip through usually show as a single spike.
- Keep your CSS current, so the swim filter knows what's plausible for you.
- Season bests matter as much as all-time ones. They show where you are now.
- Go for records on purpose sometimes: a hard effort on fresh legs is the only way your bests stay honest.

## Go deeper

- Pinot and Grappe [@pinot-2011]. Why a clean record profile tells you so much.
