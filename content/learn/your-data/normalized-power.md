---
title: "Normalized power, IF and VI"
slug: normalized-power
section: your-data
tldr: Normalized power is what a surgy ride cost you, as if ridden steady. IF compares it with FTP; VI says how surgy it was.
level: starter
evidence: B
readMinutes: 2
metrics: [np, if, vi, sweet-spot]
related: [ftp, training-load, decoupling-durability]
sources: [allen-coggan-2019, triplan-load, triplan-ride-cards, jones-vanhatalo-2017, sanders-2017]
lastReviewed: 2026-11-09
reviewer: ""
---

## The idea

Average power lies on rides with surges. Ten minutes of hard climbing and ten minutes of coasting average out to a moderate number, but your legs know better. Normalized power (NP) estimates the steady power that would have cost you the same [@allen-coggan-2019].

TriPlan computes it the standard way: a 30-second rolling average of power, raised to the 4th power, averaged, then the 4th root [@triplan-load]. Raising to the 4th power makes the hard bits count far more than the easy ones.

Two ratios come from it [@triplan-ride-cards]:

- **IF (intensity factor)** = NP ÷ FTP. 1.0 is a threshold effort; easy endurance rides sit well below it.
- **VI (variability index)** = NP ÷ average power. Close to 1.0 means you rode steadily; higher means surges, hills or a group ride.

## What the science says

NP rests on real physiology. Above critical power, fatigue builds faster the harder you push, so surges cost more than their average suggests [@jones-vanhatalo-2017].

The exact recipe, 30 seconds and the 4th power, is Coggan's design, not something trials settled. It's widely used, but treat NP as a good estimate, not a measurement [@allen-coggan-2019] [grade: C]. Indirect support comes from TSS, which is built on NP: in well-trained cyclists it was among the load scores most strongly linked to fitness gains [@sanders-2017].

"Sweet spot", a popular training band just under FTP, is a coaching idea too: hard enough to build threshold, easy enough to repeat. It's sensible, but there's little trial evidence comparing it with other ways of training [grade: C].

## In your data

::your-sessions{kind="power"}

## What to do with it

- Pace long rides and races by NP, not average power. On a flat course, a VI under 1.05 is very even pacing [@triplan-ride-cards].
- In a triathlon, keep VI low. Surges on the bike tend to be paid for on the run.
- Use IF to name the day. Well below 1.0 is endurance, close to 1.0 is a race-like effort; a planned easy ride with a high IF wasn't easy.
- NP comes from your power alone, but IF and the ride's load are only as good as your FTP. If FTP is stale, both are off.

## Go deeper

- Allen, Coggan and McGregor [@allen-coggan-2019]. The original explanation of NP, IF and TSS.
- Jones and Vanhatalo [@jones-vanhatalo-2017]. Why hard efforts cost more than their average.
