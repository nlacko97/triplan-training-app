---
title: "FTP, and how to find yours"
slug: ftp
section: your-data
tldr: FTP is roughly the highest power you can hold for an hour. Many people estimate it from a 20-minute test, and that estimate is rough.
level: starter
evidence: B
readMinutes: 2
metrics: [ftp]
related: [normalized-power, training-load, threshold-pace, power-meters]
sources: [borszcz-2018, borszcz-2019, wong-2022, allen-coggan-2019, jones-vanhatalo-2017, triplan-thresholds]
lastReviewed: 2026-11-09
reviewer: ""
---

## The idea

FTP (functional threshold power) is the highest power you can hold, more or less steadily, for about an hour [@borszcz-2018]. Almost everything power-based in TriPlan hangs off it: your power zones, the intensity factor of a ride and the training load of every session on the bike [@allen-coggan-2019].

Few people want to ride flat out for an hour just to test, so the common shortcut is a 20-minute all-out effort: FTP is taken as 95% of your average power over those 20 minutes [@borszcz-2018].

## What the science says

On average, the shortcut works. In 23 trained cyclists, FTP from a 20-minute test, a full 60-minute test and a lab threshold agreed within a few watts. For individuals it was much looser: the limits of agreement ran to about 60 W either way, and riders held their 20-minute FTP for 50.9 minutes on average, not a full hour [@borszcz-2018].

Against the lab's gold standard, maximal lactate steady state, FTP was 1.4% higher on average and closely correlated, but individual riders could be about 9% off either way [@borszcz-2019]. And it isn't a true physiological threshold: cyclists riding at FTP lasted 33.7 minutes on average, not an hour [@wong-2022].

FTP is a practical cousin of a better-defined line, critical power: below it your body settles into a steady state, above it fatigue builds until you have to stop [@jones-vanhatalo-2017].

## In your data

TriPlan also watches your rides for new evidence. It takes the higher of your best 20 minutes × 0.95 and your best 8 minutes × 0.90, and treats the result as a lower bound, because training rides are rarely all-out [@triplan-thresholds].

::your-thresholds{show="ftp"}

## What to do with it

- Test rested, with the same bike, power meter and setup each time, so changes mean something.
- Check it against your sessions. If threshold intervals at your FTP feel easy, it's probably set too low; if you can't finish them, too high.
- Re-test after each training block, or when your rides start telling a different story.
- Remember the error bars. A test tells you roughly where you are, give or take, not to the watt [@borszcz-2018].

## Go deeper

- Borszcz and colleagues [@borszcz-2018]. A careful check of the 20-minute shortcut.
- Jones and Vanhatalo [@jones-vanhatalo-2017]. Critical power: the science FTP approximates.
