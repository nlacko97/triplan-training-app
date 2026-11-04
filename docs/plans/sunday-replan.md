# Sunday re-plan: implementation plan

Feature wall card: `sunday-replan`. Owner: one Sonnet session in its own worktree.

## Goal

Every Sunday evening, for each athlete on a rolling plan, the app reviews the week that just ended, drafts next week from what actually happened, and tells them: "Next week is ready, here's what changed and why." One tap accepts it on the Plan page. **Nothing is ever applied automatically.**

This is the core weekly loop of the app. It must feel like a coach checked in, not like a cron job ran.

## What already exists (read these first)

- `server/services/review/service.ts`: `runWeeklyReview`, `runScheduledReviews` (task `review:weekly`, Sunday 17:00 UTC), findings (`findings.ts`), reflow (`reflow.ts`, `reflowService.ts`), `weekNumberOf` / `weekStartOf`.
- `server/services/plan/weekFill.ts`: `fillWeek({ userId, weekNumber, context })` drafts one week of a rolling plan into `plan_week_drafts`. `context` is free text that "overrides the outline". It needs `generationInput` plus a `plan_weeks` row for that week.
- `server/services/plan/weekDraft.ts`: `latestWeekDraft`, `acceptWeekDraft`, `discardWeekDraft`.
- `app/components/plan/week/Fill.vue`: the draft UI on the Plan page. `app/components/home/Inbox.vue`: Home inbox, which already lists drafts.
- `server/services/notifications/send.ts` (**new, already written**): `notify()` with prefs check and dedupe, `getNotificationPrefs` / `setNotificationPrefs`, `appUrl()`.
- Tables `notification_prefs` (`sunday_replan` boolean, default true) and `notification_log` (unique `(user_id, dedupe_key)`), migration `0017` (**already applied**).
- Debrief feedback: `activity_debriefs` (RPE plus a line per activity, `server/services/debrief/`).
- `server/scripts/week-fill.ts`: CLI pattern to copy.
- The athlete's timezone: `loadAthleteTimezone` / `loadAthleteToday` (`server/utils/athlete-tz.ts`).

Real data to test on: Laszlo (`5HVcEhpsxKLS8gabSoKgGnkZvMXSwnAQ`) has active plan 6 (rolling, 37 weeks, started 2026-10-26).

## Scope v1

1. **Scheduled task `plan:sunday-replan`**, cron `40 * * * *` (hourly). For each user with an active plan:
   - Skip unless the athlete's **local** time is Sunday between 18:00 and 23:59.
   - Skip if `getNotificationPrefs(userId).sundayReplan` is false. That switch turns the whole feature off, draft and email both.
   - `nextWeek` = the plan week containing local tomorrow (Monday). Skip if it's past `weeksCount`. A "plan complete" message is out of scope.
   - Skip the fill if `plan_week_drafts` already has a `status = 'draft'` row for `(planId, nextWeek)`, whatever its source. Never replace a draft the athlete or Claude made. Still send the email; see below.
   - Skip the fill if the plan can't be filled (no `generationInput`, or no `plan_weeks` row). Send the review-only email instead.
   - Make sure the just-ended week has a persisted review: call `runWeeklyReview(userId, currentWeek, { source: 'scheduled', asOf })`. It's idempotent, and if `review:weekly` already ran it's fine to recompute.
   - Build the **re-plan context** (below) and call `fillWeek({ userId, weekNumber: nextWeek, context })`.
   - Mark the draft: put `{ trigger: 'sunday', why: string[], reviewWeek: number }` into the draft's `summary` jsonb. **Don't add a new `source` enum value.** Use an update after `fillWeek` returns the draft id, or add an optional `meta` parameter to `fillWeek` that gets merged into `summary`.
   - `notify({ kind: 'sunday_replan', dedupeKey: \`sunday-replan:plan${planId}:w${nextWeek}\`, href: \`/plan?week=${nextWeek}\` … })`.
   - One user failing must not stop the loop. Log per-user errors the way `runScheduledReviews` does.
   - Register it in `nuxt.config.ts` `scheduledTasks`, and add `server/tasks/plan/sunday-replan.ts`.

2. **Re-plan context builder.** This is the heart of the feature, so make it **deterministic** and unit tested. `server/services/plan/sundayContext.ts`: `buildSundayContext(input) → { context: string; why: string[] }`, where `input` is plain data (review metrics + findings, debrief RPE/feel lines, active notes like sick/travel/niggle with an expiry in the next 7 days). Keep the DB loading in a separate thin function so the builder stays pure.
   - `context` is what the fill model reads. Example:
     `Last week: 9 h 12 of 11 h planned (84%). Missed: Thu bike intervals. Long run felt RPE 8 (planned easy). Athlete notes: left knee niggle (until 2026-11-12). Keep next week's load near last week's actual, no more than +10%; move intensity away from the day after the long run.`
   - `why` is 2–4 short athlete-facing lines for the email and the banner, in plain words, no jargon:
     "You did 84% of last week, missing Thursday's intervals."
     "Your long run felt harder than planned, so Tuesday is easy."
     "Knee note: no track session this week."
   - Rules for the guidance lines. Use the existing review findings and fatigue summary (`summarizeFatigue`); don't invent new thresholds unless the review has none:
     - Compliance under 70%: hold next week's load at last week's *actual*, not the outline.
     - A missed key session: say it can come back only if it fits the hard-day rules (`shared/planRules.ts`). Don't stack it.
     - Fatigue status "overreaching" or similar, or RPE well above plan on easy sessions: cut intensity, keep volume.
     - Sick or travel notes overlapping next week: pass them through verbatim inside the notes block (`fillWeek` already sanitises).
   - Tests in `tests/unit/sundayContext.test.ts`: a good week, a missed-key-session week, a sick week, a high-RPE week, and an empty week (no data → neutral context, `why` says "Here's next week as planned.").

3. **Email** (through `notify`). Subject: `Next week is ready: <dates>`, for example `Next week is ready: 10–16 Nov`. Text: the `why` lines, then 1-line summaries of next week's key sessions (from the draft), then the link. Provide a simple inline-styled HTML version: one column, the app's accent colour hard-coded (email can't use CSS vars), and a "Review next week" button. Without `RESEND_API_KEY` it logs to the console, which is fine for verification.
   - Review-only email (plan can't be filled, or a draft already exists): `Your week in review` with the `why` lines and a link to `/plan`. If an existing draft is pending: "You have a draft for next week waiting."

4. **Plan page and Home.**
   - In `Fill.vue`, when the shown draft has `summary.trigger === 'sunday'`, show a small banner above it: "Drafted Sunday evening from how last week went", then the `why` lines, then the existing Accept / Discard actions. Use the existing tokens (`--surface`, `--ink`, `--mute`, `--accent`); no hex.
   - `/plan?week=N` must open on week N. Check whether the page already reads the query; add it if not.
   - Home: the inbox list is built in `app/pages/index.vue` (`const inbox = computed<InboxItem[]>`) and rendered by `app/components/home/Inbox.vue`. Change only the existing draft item so a Sunday draft reads "Next week is ready" and links to `/plan?week=N`. That block is the one edit you may make in `index.vue`.

5. **Settings → Notifications.** This session owns this section; the friends session won't touch Settings.
   - API: `GET /api/notifications/prefs` and `PUT /api/notifications/prefs` (zod-validated body `{ sundayReplan?: boolean, friendEmail?: boolean }`), using `requireAuth`.
   - UI: a "Notifications" card on `app/pages/settings/index.vue`, or a new `app/pages/settings/notifications.vue` linked from the settings index if the index is already crowded. Two switches:
     - "Sunday re-plan: draft next week on Sunday evening and email me"
     - "Friends: email me friend requests and training invites"

6. **CLI**: `server/scripts/sunday-replan.ts --user ID [--dry-run] [--force-time] [--no-email]`.
   - `--dry-run` prints the context and the `why` lines without calling the model.
   - `--force-time` ignores the Sunday 18:00 window.
   - Add it to the command list in the plan doc's "CLAUDE.md notes" section (below), not to CLAUDE.md itself.

## Non-goals (v1)

- Web push, a morning brief, or a weekly digest beyond this one email.
- Plans without an outline getting a draft (they get the review-only email).
- Auto-accepting anything.
- A new AI call for the "why" lines. They're deterministic. `fillWeek`'s own `rationale` is extra detail on the Plan page.

## Rules for this parallel session (important)

Two other sessions are working at the same time (Season Wrapped, Friends v1), each in its own worktree.

- **Don't generate or edit migrations, and don't edit `server/db/schema/*`.** The tables you need already exist. If you truly need a column, stop and say so in your final report.
- Don't edit `app/components/ui/nav-items.ts`, `server/utils/auth.ts`, `app/middleware/*`, `package.json`, or `CLAUDE.md`. In `app/pages/index.vue` touch only the draft item of the inbox computed. The other sessions also make small edits there, and the main session merges them.
- Files you own: `server/tasks/plan/*`, `server/services/plan/sunday*.ts`, `server/api/notifications/*`, the settings notifications UI, `app/components/plan/week/Fill.vue`, plus a one-line `scheduledTasks` addition in `nuxt.config.ts`.
- Follow CLAUDE.md conventions: athlete-local "today", `userLiveWorkouts`, `mergePlanSessions`, colour tokens, `useConfirm`, and `useAsyncData` hydration.

## Verification (definition of done)

1. `npx vitest run`, `npx nuxt typecheck` (0 `error TS`) and `npx eslint app server shared` (0 errors) are all green.
2. Without calling the model: `npx tsx server/scripts/sunday-replan.ts --user 5HVcEhpsxKLS8gabSoKgGnkZvMXSwnAQ --dry-run --force-time` prints a sensible context and `why` for Laszlo's real last week (Nov 2–8 is plan week 2). Paste the output into your final report.
3. One real run with the model (costs a few cents, allowed): `--force-time --no-email`. Confirm a draft row with `summary.trigger = 'sunday'`. Then **discard that draft** (`discardWeekDraft`) so Laszlo's real Plan page isn't left with a test draft, unless he says to keep it.
4. Run the email path once with no `RESEND_API_KEY` set and paste the logged email.
5. UI smoke test (CLAUDE.md "Verifying UI changes" and `docs/AUDIT_2026-10.md` §5): build, run, screenshot `/plan?week=N` showing the Sunday banner (with a temporary draft), Home with the inbox item, and Settings notifications, in light desktop and dark 390px. No console errors, hydration warnings or horizontal overflow. Discard the temporary draft afterwards.
6. Commit on your branch with a clear message. Don't push or merge.

## CLAUDE.md notes (fill in at the end)

Write here the 3–5 lines that should go into CLAUDE.md (conventions and the CLI command). The main session merges them.

Add to the **Commands** block:

```bash
npx tsx server/scripts/sunday-replan.ts --user ID [--dry-run] [--force-time] [--no-email] [--next-week N --review-week M]   # Sunday re-plan: context + why lines, draft, email
```

Add to **Conventions**:

- **Sunday re-plan:** scheduled task `plan:sunday-replan` (hourly, `40 * * * *`) runs `runScheduledSundayReplans` (`server/services/plan/sundayReplan.ts`). Per athlete it acts only on their local Sunday 18:00–23:59, only if `notification_prefs.sunday_replan` is on, only on a **rolling** plan with an outline row for the week (other plans get the review-only email). It never replaces a `plan_week_drafts` row with `status = 'draft'`; it reviews the ended week (`runWeeklyReview`), builds the fill's `context` + 2–4 athlete-facing `why` lines with the pure, tested `buildSundayContext` (`sundayContext.ts`; deterministic, no model), calls `fillWeek`, and marks the draft with `summary.trigger = 'sunday'`, `summary.why`, `summary.reviewWeek` (no new `source` value; types in `shared/schemas/weekDraft.ts`). Then `notify({ kind: 'sunday_replan', dedupeKey: 'sunday-replan:plan<id>:w<week>' })` with the email from `sundayEmail.ts` (accent hex is hard-coded there on purpose: email has no CSS vars). Nothing is ever applied; the athlete accepts on the Plan page.
- **Where it shows:** `Fill.vue` shows a "Drafted Sunday evening…" banner with the `why` lines when `summary.trigger === 'sunday'`; the Home inbox item reads "Next week is ready". Settings has a Notifications card (`SettingsNotificationPrefs`, `GET/PUT /api/notifications/prefs`).
- **Testing it:** `--dry-run --force-time` prints the context without a model call (on a weekday it acts as if the coming Sunday were tonight and reviews only what was due before today). A real run is ~100 s and a few cents; if the target week already has a draft waiting the run reports `draft_waiting`, so use `--next-week N --review-week M` on a free week and discard the draft afterwards. `.env` has a real `RESEND_API_KEY`: run with `RESEND_API_KEY=` to log the email instead of sending it.

