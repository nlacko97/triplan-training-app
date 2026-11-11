---
title: "Moving time vs elapsed time"
slug: moving-time
section: your-data
tldr: Moving time leaves out the stops; elapsed time is the clock from start to finish. TriPlan uses moving time for pace and load.
level: starter
evidence: C
readMinutes: 2
metrics: [moving-time]
related: [training-load, grade-adjusted-pace, watch-settings]
sources: [triplan-session-data, triplan-load]
lastReviewed: 2026-11-09
reviewer: ""
---

## The idea

Every session has two clocks. Elapsed time runs from the moment you press start to the moment you press stop, coffee break and traffic lights included. Moving time counts only the time you were actually moving.

On a club ride with a café stop, the two can differ by an hour. On a track session with standing recoveries, by many minutes. Both numbers are true; they just answer different questions: how fast did I move, and how long did it take?

## What the science says

This one is bookkeeping, not science: the important thing is to be consistent [grade: C]. TriPlan calculates every pace from moving time and keeps elapsed time separately, so a red light doesn't make your run look slower [@triplan-session-data]. Training load is also based on moving time: power and pace load scale with moving hours, and heart-rate load counts only moving samples [@triplan-load].

The catch is what "moving" means. Standing still between intervals is real recovery, and it doesn't count as moving. That's usually right for pace, but it means a session's moving time can be shorter than how long it took out of your day.

## In your data

::your-sessions{kind="moving"}

## What to do with it

- Compare paces using moving time, as TriPlan does.
- For planning your day, use elapsed time. That's how long the session really takes.
- Check your watch's auto-pause. If it pauses too eagerly on slow climbs, moving time and pace both suffer.
- In races, only elapsed time counts. Transitions, aid stations and toilet stops are all on the clock.

## Go deeper

- See how training load uses moving time in the training load article.
