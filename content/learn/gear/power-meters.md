---
title: "Power meters, and why calibration matters"
slug: power-meters
section: gear
tldr: Power meters are precise but not always true; some read 5% off. Zero-offset before rides, keep one meter, retest FTP when you switch.
level: starter
evidence: B
gradeScale: explainer
readMinutes: 2
metrics: [ftp, np, tss]
related: [ftp, normalized-power, training-load, testing]
sources: [maier-2017, bouillod-2017, allen-coggan-2019, triplan-load]
lastReviewed: 2026-11-11
reviewer: ""
---

## The idea

A power meter measures the force you put through the pedals and how fast you turn them: watts, the rate at which you do work. Unlike heart rate, the number doesn't change because you're hot or tired: the same watts are the same output.

But it's still a sensor. Two things matter: precision (does it read the same for the same effort?) and trueness (is the number right?). A meter can be very consistent and still read 5% low every ride.

## What the science says

When 54 power meters from 9 brands, as used by real cyclists, were checked against a physics-based reference, they read 0.9% low on average. The spread was wide, though, and 6 were off by more than 5%. Ride-to-ride precision was good, about 1.2% [@maier-2017].

Conditions matter too. Testing three popular meters against a lab-grade SRM, all were reproducible, but some read about 4.5–5.1% low at certain intensities, one read 4.4% lower standing than seated, and vibration from rough roads lowered readings [@bouillod-2017].

Everything downstream depends on it. Training load (TSS) is scaled to your FTP: an hour at FTP scores 100, so a wrong FTP skews every number [@allen-coggan-2019]. TriPlan computes power load as moving hours × (NP ÷ FTP)² × 100 [@triplan-load].

## In your data

Your power-based sessions:

::your-sessions{kind="power"}

## What to do with it

- Do a zero-offset (calibration) before rides, especially after big temperature changes.
- Keep one power meter as your reference. A trainer and a bike meter often read differently; don't mix them for FTP.
- Switched meters or bikes? Retest FTP, or at least compare a few rides on both.
- Keep the battery charged and the firmware current.
- Single-sided meters double one leg. Fine for training, but don't compare them with dual-sided numbers.

## Go deeper

- Maier and colleagues [@maier-2017]. How far off real-world power meters are.
