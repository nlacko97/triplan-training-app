---
title: "Predicting your race time"
slug: predicting-race-time
section: racing
tldr: Calculators that scale a shorter race work up to a half marathon, but flatter you over a marathon. Running off the bike costs more.
level: starter
evidence: C
readMinutes: 2
metrics: [threshold-pace, ftp]
related: [pacing, threshold-pace, bricks, testing]
sources: [vickers-2016, millet-vleck-2000, hue-1998]
lastReviewed: 2026-11-11
reviewer: ""
---

## The idea

Knowing roughly what time you can do matters for pacing: go out at a pace you can't hold and the last hour is a death march.

Many race-time calculators take a recent race and scale it up. A 10 km time predicts a half marathon, a half predicts a marathon. They assume you slow down by a fixed factor as the distance grows.

## What the science says

The best-known formula is Riegel's: the longer time equals the shorter time multiplied by the distance ratio raised to a power of about 1.06–1.07. In 2,303 recreational runners it predicted 10 km and half-marathon times well, but marathon times at least 10 minutes too fast for half the runners [@vickers-2016]. Adding weekly mileage made the prediction much better: how much you train matters, not just how fast you are [@vickers-2016].

A triathlon run comes after the bike. Running off the bike raises breathing and heart rate and makes running cost 1.6% to 11.6% more energy, more in less skilled triathletes [@millet-vleck-2000]. Even at the same speed, heart rate ran 175 against 168 off a 40 km ride [@hue-1998]. So expect a run-only prediction to be optimistic for a triathlon run [grade: C].

## In your data

Your recent best efforts are the starting point for any prediction:

::your-records{category="run"}

## What to do with it

- Use a calculator for races up to a half marathon. For anything longer, add a margin.
- The less you train relative to the distance, the bigger the margin.
- For a triathlon run, start from your off-the-bike pace in bricks, not your open-race times.
- Predict your bike from power, not speed: wind and hills change speed, not watts.
- Treat any prediction as a range, and plan to start at the slow end of it.

## Go deeper

- Vickers and Vertosick [@vickers-2016]. Why calculators flatter long races, and how weekly mileage fixes it.
