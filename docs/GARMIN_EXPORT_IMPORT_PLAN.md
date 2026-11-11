# Plan: import Garmin history from the "Export Your Data" zip

Status: built 2026-11-03 (phases 0-3, hardening partly). Not yet smoke-tested in a browser.

## What was built, and where it differs from the plan

Phase 0 was done against Laszlo's Nov 2025 export (357 activities, ~9.9k FIT files):

- Activities are in `DI-Connect-Fitness/<email>_<n>_summarizedActivities.json` as `[{summarizedActivitiesExport:[…]}]`: epoch-ms times, durations in ms, distance/elevation in cm, speeds ÷ 10.
- The FIT files in `DI-Connect-Uploaded-Files/UploadedFiles_*.zip` are named by an upload id, **not** the activityId, and 9.9k of 10k are all-day monitoring. They are matched by `file_id.time_created` against the summary start (±5 s); the multisport parent wins over its first leg.
- HRV status is not in the export, apart from ~2 months of `healthStatusData`. Readiness starts from the first API sync, as feared.
- `heartRateZones.json` has the same shape as the Personal API's, so it seeds `garmin_config.hrZones` (LTHR / max HR). Without it every imported load is an "estimate".

Code: `shared/garminExport.ts` (mappers, FIT header reader, browser-safe), `server/services/garmin/exportImport.ts`, `server/api/import/garmin/{records,pending-files,files,finish,status}`, `app/composables/useGarminImport.ts` (zip.js), `app/components/settings/GarminImportCard.vue` (Settings → Data sources and onboarding), CLI `server/scripts/garmin-export-import.ts --user ID --dir DI_CONNECT`. The endpoints are fewer than planned (`records` carries summaries and wellness; `pending-files` replaces the manifest). The job runs in-process under `sync_jobs` type `garmin_import`.

Measured on the real export (357 activities): 339 recordings matched, 0 unmatched, 346/352 loads HR-based. Against intervals.icu for the same sessions: 274 matched by start time, 97 within ±2 load, total −10%. The gap is thresholds: no FTP / run pace / CSS history exists, so power and pace load fall back to HRSS. Accepting the threshold suggestions (detection runs at the end of the import) and recomputing closes most of it. The ≥ 99% parity goal is **not** met yet; seeding dated thresholds from the export's power zones and per-activity `lactateThresholdBpm` is the follow-up.

**10 Nov 2026 fixes** (after the first real browser import, test user `jNY0J4YP4L0OvQOqDXQuW1Z8NKTj1bqN`):
- Sleep was dropped: the browser posts UDS, sleep and HRV in separate batches and `importWellness` did insert-or-skip, so only the first part survived. Days written by the import are now merged (`mergeExportDay`); API-filled days are still left alone.
- HRV: `healthStatusData.json` (overnight RMSSD, ~13 months) is now read. Its status/limits are Health Status's wide range, not HRV Status's balanced band, so only `lastNightAvg` is kept. Matches intervals.icu on 401 of 402 nights.
- Resting HR: UDS `restingHeartRate` is a 7-day average; the day's value is `currentDayRestingHeartRate` (it also feeds HRSS).
- Threshold history: `userBioMetrics.json` holds every dated change of Garmin's LTHR, lactate-threshold speed (×10 m/s) and cycling FTP (`sportId` 2). `exportBiometricsToThresholds` reduces it in the browser, `importThresholdHistory` writes `source = 'garmin_export'` rows before the recompute. 2026 load vs intervals went −27% → −11% (the rest is run pace load: intervals' stored threshold was too slow).
- LTHR detection ran before onboarding stored max HR, so its 85 % gate was 0 and easy runs counted (159 bpm). It now falls back to the profile, Garmin's HR zone setup, then the second-highest session max HR (`lthrGateMaxHr`).
- Repair an older import: `garmin-export-import.ts --user ID --dir DI_CONNECT --wellness-only`, then `--thresholds-only`, then `garmin-sync.ts --user ID --recompute-local`.

Still open: per-user caps, a Safari smoke test, privacy-page wording, decoupling for Garmin rows (payload `decoupling` is null; intervals sends it), onboarding prefill of height / weight / max HR / FTP from the export.

## Why

Garmin's **Starter** tier (the multi-user API we are applying for) gives **no historical backfill**: a new athlete starts with an empty app, so no fitness curve, no thresholds and nothing for the coach to read. Every Garmin user can request a full GDPR export of their account. Importing that zip gives a new athlete their whole history on day one. It also covers athletes who never connect intervals.icu, and anyone whose API key has expired.

The import feeds the **same pipeline the Personal API sync already uses**: `garmin_activities` (summary), `garmin_fit_files` (original files), `garmin_daily` (wellness), then `computeActivityLoad` → `projectGarmin`. Every page, the coach tools and the load engine then work unchanged.

## How the athlete gets the zip

Garmin Connect (web) → Account settings → Data Management → **Export Your Data** → "Request Data Export". Garmin emails a download link, usually within a few days. The zip is often **1–5 GB** for a few years of training. We show these steps in the app, in onboarding step 1 and in Settings → Data sources.

## Export layout (to verify against a real export first)

From what is publicly known; **phase 0 confirms this against Laszlo's own export** before anything is coded:

| Path in the zip | What we need from it |
|---|---|
| `DI_CONNECT/DI-Connect-Fitness/*_summarizedActivities.json` | Activity summaries (id, type, start time, duration, distance, HR, power…). Units differ from the Personal API (distance likely in cm, durations in ms). |
| `DI_CONNECT/DI-Connect-Uploaded-Files/UploadedFiles_*.zip` | Nested zips with the **original FIT files**, named with the activityId. These carry the streams the load engine needs. |
| `DI_CONNECT/DI-Connect-Wellness/*_sleepData.json` | Sleep per night (duration, stages, score). |
| `DI_CONNECT/DI-Connect-Aggregator/UDSFile_*.json` | Daily summaries: resting HR, steps, stress, Body Battery. |
| HRV status (location unknown) | May be missing from the export. If so, readiness starts from the first API sync. |
| Everything else (photos, gear, courses, social) | Ignored. |

## Key design decision: unzip in the browser, upload only what we need

Uploading a 3 GB zip to a 512 MB droplet is the wrong shape. Instead:

- The page opens the zip **in the browser** with a streaming zip reader such as `@zip.js/zip.js`. It reads only the central directory, then the entries we need, via `File.slice`, so memory stays flat.
- It extracts the summaries JSON, the wellness JSON, and the FIT files from the nested `UploadedFiles_*.zip`.
- It uploads them **in batches** (e.g. 25 FIT files or about 5 MB per request) to an authenticated endpoint, with a progress bar and resume: the server reports which activityIds it already has, and the client skips those.
- Typical payload: about 700 FIT files × ~60 KB ≈ 40 MB instead of gigabytes.
- The server never unzips untrusted multi-GB archives, so there is no zip-bomb or disk-pressure risk. It still validates every file: FIT header check, size cap of 5 MB per file, JSON schema.

## Server side

1. **`POST /api/import/garmin/manifest`**: the client sends the list of activityIds and days it found. The server answers with those it already has (from Starter webhooks or an earlier import), so the client uploads only what's missing. It creates an `import` job row.
2. **`POST /api/import/garmin/batch`**: multipart upload of FIT files plus summaries and wellness records.
   - Summaries become `garmin_activities.summary`, mapped through a new `normalizeExportActivity()` into the **same field names and units as the Personal API summary**. Everything downstream (`activityLoadFields`, `activityLocalDate`, `normalizeGarminActivity`) then works untouched.
   - FIT files go to `garmin_fit_files`, or to compact streams once the storage trim from the deploy plan lands.
   - Wellness goes through a new `exportDayToRaw()` into the existing `GarminDayRaw`, then `normalizeGarminDay`.
   - Upserts are keyed on `(user_id, garmin_activity_id)` and `(user_id, entry_date)`, so importing twice, or overlapping with webhook data, is harmless.
3. **`POST /api/import/garmin/finish`** enqueues the heavy part as a background job:
   - **Thresholds first.** Run the `--seed-thresholds` logic from `garmin-sync.ts`, then threshold detection, so `athlete_threshold_history` has dated values. Load must never use today's thresholds for an old activity.
   - `computeActivityLoad` for each imported activity, with multisport slicing and device dedupe as today (`dedupe.ts`; legs keyed by `summary.parentId`).
   - `projectGarmin(userId)`, then durability and records backfills.
   - Progress goes into the job row and the UI polls it. About 700 activities took about 10 minutes for Laszlo's API backfill.
4. **Job runner:** the deploy plan puts jobs in a Postgres table with a worker process. Until that exists, use `sync_jobs` with the existing single-running-job lock and run in-process.

## UI

- **Settings → Data sources → "Import Garmin history"** card:
  - steps to request the export
  - a file picker or drop zone
  - three progress stages: reading the zip, uploading N of M, processing on the server
  - a final summary: activities imported, date range, days of wellness, and anything skipped with a reason (no file, unsupported sport, duplicate)
- **Onboarding step 1:** under "Connect your watch", add "Have years of training? Import your Garmin export". It can run while the athlete fills in the rest of onboarding.
- The coach gets a notebook note when the import finishes ("History imported back to 2023-04-02"), so it knows the long-term data is there.

## Phases

| Phase | Work | Done when |
|---|---|---|
| 0. Verify format | Laszlo requests his export. A scratch script lists the zip structure and samples each JSON. Pin the field names and units, then write a tiny anonymised fixture. | Section above rewritten from facts. |
| 1. Mapping + parity | `normalizeExportActivity`, `exportDayToRaw` and filename → activityId parsing, with unit tests on the fixture. Parity script: export summaries against API summaries for the same activityIds, and load/CTL from imported FITs against the current Garmin rows (`load-parity.ts` pattern). | ≥ 99% of overlapping activities match on date, sport, duration and load (±2). CTL mean diff < 1. |
| 2. Server endpoints + job | manifest, batch and finish endpoints, job progress, idempotent upserts, size and rate limits. Test with a copy-user like `GarminOnlyTest…`. | Importing Laszlo's export into an empty test user reproduces his Garmin-only CTL curve. |
| 3. Browser extraction + UI | zip.js reader, batching, resume, progress, the Settings card and the onboarding hook. Mobile Safari probably can't handle multi-GB files, so desktop is recommended and the UI says so. | Smoke test with the real export in Chrome and Safari; no page memory blow-up. |
| 4. Hardening | Per-user import cap (e.g. 1 running import, 20k activities), error states, re-import, delete imported data with the account (already covered by cascade). | Error paths covered in tests. |

Rough size: phase 0 is half a day once the export arrives; phases 1–3 are about 3–4 focused days; phase 4 is about 1 day.

## Open questions

- Does the export include HRV status and training readiness? If not, readiness starts empty until enough API days arrive (the 60-day baseline needs about 2 months).
- Running GAP: imported runs get the same Garmin-vs-intervals pace-load gap as the API rows (−2.7%). It's the same follow-up as building our own GAP model.
- Garmin terms: this is the athlete's own GDPR export uploaded by them, not data from Garmin's API. Still list it on the privacy page as data the athlete provides. Before sending it to OpenAI, apply the same AI-processing disclosure we give Garmin in the Starter application.
- Storage: if the compact-streams trim lands first, the import should write compact streams directly and keep raw FIT only for 30 days.
