# Swim workouts in the builder: plan

Status: step 2 done (2026-11-02): `swim` is a `WorkoutSport`, 20 swim cases are in the corpus, and the workout spec/checker (`shared/workout/spec.ts`, `check.ts`) writes swim rests as `intensity=rest`. Builder UI, send-offs and own swim load are still open. Findings below were checked against intervals.icu's own parser on 2026-10-15 (temp-folder method, see `scripts/intervals-parse-corpus.mjs`).

## What intervals does with swim text (verified)

- Distances work: `100mtr`, `1.5km`, `100y` (yards → 91.44 m). Pool sets are distance-based, which is what Garmin pool workouts need.
- Pace: `1:50/100m Pace`, `1:45-1:50/100m Pace`, `1:40/100y Pace`, `95% Pace`. A unitless `2:00 Pace` uses the sport default (/100m).
- **No rest keyword.** `- 20s rest` is an untargeted 20 s step. Only `intensity=rest` marks it as a rest.
- **No send-offs.** `on 2:00` is ignored. A send-off has to be turned into rest = send-off − expected swim time.
- **No stroke or equipment syntax.** `Kick`, `Drill`, `Pull buoy`, `backstroke` are cue text only.
- `CSS` is not a keyword. Use `% Pace` against the swim threshold pace.
- `Zn Pace` estimates are wrong for Laszlo (100 m in 36 s) because his intervals swim pace zones are null. `% Pace` and absolute paces estimate correctly.
- Load: pace-only swims get **no** training load from intervals (`icu_training_load` null). Only HR targets produce load.
- Laszlo's intervals swim threshold is 0.8333 m/s = 2:00/100m. His tested CSS is ~1:52 (memory: laszlo-css-test-2026-09), so it needs updating before `% Pace` targets mean anything.

## What reaches the watch (verified: FIT export of pushed events)

`GET /events/{id}/download.fit` returns the FIT workout intervals sends to Garmin. I decoded it for a test swim, run and ride (pushed to 2030, then deleted). Note: fit-file-parser keeps only the last `workout_step` in list mode, so collect steps manually.

**Swim**
- **No pace targets reach the watch.** Every swim step is `target_type: open`, whether it was written as `95% Pace`, `1:45/100m Pace` or `Z2 Pace`. Pace targets only drive the preview and the intervals estimate. The watch gets distance plus step name.
- Distance steps stay distance steps (`duration_type: distance`, in cm). Time steps stay time steps.
- `intensity=rest` becomes a **Garmin rest step**. `- Rest 30s` / `- 15s rest` become an ordinary 30 s / 15 s *swim* step, which is wrong in a pool.
- Repeats become proper FIT repeat steps, named after the header (`Main 4x`).
- `press lap` becomes an `open` step (ends on lap button). Warmup/Cooldown carry over as step intensity, and the cue is the step name.
- No pool length is sent (`workout` message has none). The athlete sets it on the watch.

**Run / ride (for reference; confirms the builder preview)**
- Run pace → `speed` targets in mm/s that match the preview exactly (Z2 Pace 6:09–5:26/km). HR → `heart_rate` targets (+100 offset). Z1–Z2 HR = 110–153 bpm.
- Ride power → `power_lap` targets (+1000 offset), e.g. 88–94 % → 208–222 W. A single value gets a small band (250w → 243–257 W).
- **Ramps are not sent as ramps.** `ramp 50-75%` arrives as one 118–177 W band, and a run ramp as one wide speed band. The builder now says so on ramp steps.
- `freeride` / `maxeffort` → `open` steps.

## Still to verify

1. Open water: whether OW sessions should be time or `press lap` based (distance from GPS in open water is unreliable).
2. Whether pace targets can be sent for swims at all, either in a later intervals version or another field. Today they can't, so the plan assumes none.

## Design decisions to make

- **Sport model:** add `swim` to `WorkoutSport`, intervals type `Swim` (and `OpenWaterSwim`?). Default pace unit /100m.
- **Rest:** must be written `- 20s intensity=rest` to become a Garmin rest step. Add a swim-only warning on `rest` in a step without `intensity=rest`, with a quick fix, plus autocomplete. Don't invent syntax.
- **Targets:** since the watch gets no swim pace, show swim targets as "for you, not on the watch". Put the target pace into the step name (cue), e.g. `- CSS+3 1:55 100mtr 95% Pace`, so it's visible on the watch. Cue text can't contain duration tokens, so test what survives.
- **Send-offs:** an optional helper (“8×100 on 1:50”) that expands to explicit steps with computed rests, writing plain intervals syntax.
- **Strokes/equipment:** keep them as cue text (`- Kick 100mtr 80% Pace`). Maybe a fixed cue vocabulary so the chart can tag drill, kick and pull.
- **Preview:** use distance-first layout (bar width by distance), with estimated time from % Pace / CSS. Ignore `Zn Pace` for swim, or warn when swim pace zones are missing.
- **Load:** compute our own swim load (sTSS-style, IF = CSS / pace, cubed) and label it ours, because intervals gives none.
- **Templates:** CSS sets (e.g. 8×100 @ CSS +3 s, 15 s rest), threshold 400s, technique/drill session, OW-specific (sighting, pace changes, `press lap`), and a CSS test (400 TT + 200 TT).
- **Plan integration:** `workoutSportFor('swim')` → swim. The existing push converter already maps swim sessions to `Swim`.

## Suggested order

1. ~~Decode the FIT export~~ (done, see above).
2. Parser/resolver support for swim plus corpus cases (`scripts/intervals-parse-corpus.mjs extra.json` with type `Swim`).
3. Builder preview (distance axis), rest quick fix, templates.
4. Send-off helper and own swim load.
5. Update the intervals swim threshold to tested CSS (user decision: it changes nothing historical except swim pace zones).
