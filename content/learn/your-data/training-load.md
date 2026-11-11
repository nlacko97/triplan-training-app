---
title: "Training load: three models, one number"
slug: training-load
section: your-data
tldr: Load scores each session by how long and how hard it was, scaled so an hour at your threshold scores 100.
level: starter
evidence: B
readMinutes: 2
metrics: [tss, hr-load, pace-load]
related: [ctl-atl-tsb, ftp, threshold-hr]
sources: [allen-coggan-2019, triplan-load, morton-1990, foster-2001, sanders-2017, wallace-2014]
lastReviewed: 2026-11-09
reviewer: ""
startHere: 3
---

## The idea

Your body doesn't care whether you rode, ran or swam. It cares how much stress it got. Training load turns every session into one number so sessions can be added up, compared and fed into your fitness and fatigue. The anchor: an hour at your threshold, the hardest effort you could hold for about an hour, scores 100 [@allen-coggan-2019].

TriPlan gets there in one of three ways, picked per sport: rides use power, then heart rate; runs use pace, then heart rate; swims use heart rate, then pace [@triplan-load]:

- **Power (TSS)** for rides with a power meter: moving hours × (normalized power ÷ FTP)² × 100.
- **Pace load** for runs (and swims without heart rate): the same shape, with your grade-adjusted pace against your threshold pace.
- **Heart-rate load (HRSS)** for swims, and for rides and runs with no power or pace: heart-rate time weighted so hard minutes count more, scaled so 60 minutes at threshold heart rate scores 100.

In power and pace load, intensity is squared, so going harder costs far more than going longer. Doubling the intensity for the same time quadruples the load.

## What the science says

Load scores grew out of Banister's training impulse (TRIMP): heart-rate time weighted toward the hard minutes, feeding a model in which every session builds both fitness and fatigue [@morton-1990]. Coggan's TSS applies the same idea to power [@allen-coggan-2019].

A simpler cousin works too. Rate how hard the whole session felt on a 0–10 scale and multiply by its minutes: that "session RPE" tracked a heart-rate load closely in both cycling and basketball [@foster-2001].

Load scores do track real fitness. In 15 well-trained cyclists over 10 weeks, every method was strongly linked to their fitness gains, with power-based TSS among the strongest (r = 0.75–0.79) [@sanders-2017]. In runners, pace-, heart-rate- and RPE-based load all predicted race performance reasonably well [@wallace-2014].

The three models measure different things, so the same session can score differently by power, pace and heart rate. None of them knows about heat, sleep or a sore calf [grade: C].

## In your data

::your-sessions{kind="load"}

## What to do with it

- Compare load across weeks, not across sports. A score of 100 on the bike and 100 running don't leave your legs the same the next day [grade: C].
- Keep your thresholds current. Every load is relative to your FTP, threshold pace or threshold heart rate, so an old threshold skews every number [@triplan-load].
- Log how hard it felt. Session RPE is a valid load measure on its own, and a gap between feel and numbers is worth noticing [@foster-2001].
- No heart rate, power or pace at all? TriPlan scores 36 per hour, an easy effort [@triplan-load].

## Go deeper

- Allen, Coggan and McGregor [@allen-coggan-2019]. Where TSS comes from, by the person who invented it.
- Foster and colleagues [@foster-2001]. Why "how hard did it feel?" is real data.
