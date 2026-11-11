---
title: "Training Effect, Body Battery and stress"
slug: garmin-metrics
section: your-data
tldr: Training Effect, Body Battery and stress are your watch maker's own heart-rate models. Use them as hints, and check them against how you feel.
level: starter
evidence: C
readMinutes: 2
metrics: [training-effect, body-battery, stress, training-status, spo2, respiration, steps]
related: [hrv, readiness, watch-vo2max]
sources: [firstbeat-te-2012, firstbeat-recovery-2012, molina-garcia-2022, de-zambotti-2019]
lastReviewed: 2026-11-09
reviewer: ""
---

## The idea

Garmin watches use models from Firstbeat to turn your heart rate into friendly numbers. They're not measurements but estimates, built on a few well-known ideas.

- **Training Effect** estimates the after-burn of a session (EPOC, the extra oxygen your body uses to recover) from heart rate, then rates it from 1 to 5 against how active you've been lately: maintaining, improving, highly improving, overreaching [@firstbeat-te-2012].
- **Stress** and **Body Battery** come from beat-to-beat heart data, especially overnight, sorted into stress and recovery states against your own reference values [@firstbeat-recovery-2012].
- **Training status**, **SpO₂**, **respiration** and **steps** are further estimates layered on the same sensors.

## What the science says

The models are described by the company that makes them, in white papers, not tested by independent researchers in the way load or HRV models have been [@firstbeat-te-2012] [grade: C].

Where independent checks exist, as for VO2max, they show the same pattern: decent on average, rough for an individual. Watch VO2max estimates from exercise data, for example, were unbiased on average but often several points off for one person [@molina-garcia-2022]. Sleep and recovery algorithms are proprietary and change with firmware, so scores from different devices or firmware versions don't compare directly [@de-zambotti-2019].

## In your data

::your-sessions{kind="training-effect"}

## What to do with it

- Use Training Effect to check intent. An easy day that scored "improving" wasn't easy.
- Read Body Battery and stress across days, not hour to hour. A low morning after a big day is expected.
- When the watch and your body disagree, believe your body, and look at HRV and resting heart rate for a second opinion.
- Don't compare these numbers across brands or between people; they're tuned to you and to one company's model.

## Go deeper

- Firstbeat's Training Effect white paper [@firstbeat-te-2012]. How the model is built, from its makers.
- de Zambotti and colleagues [@de-zambotti-2019]. Why proprietary wearable algorithms need care.
