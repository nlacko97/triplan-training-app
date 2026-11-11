# Notifications v2: push-only nudges

Built 9 Nov 2026 on top of web push (`docs/HANDOVER_2026-11-09.md` §3).

## Groundwork

- **Channels per kind.** `KINDS` in `server/services/notifications/send.ts` says which
  pref switch gates a kind and whether it is `email` (email + push to subscribed
  devices, as before) or `push` (devices only, never email).
- **Push switches.** `notification_prefs.push_feel_prompt / push_thresholds /
  push_watch_check / push_readiness` (migration `0022`), default on: they only reach
  a phone the athlete turned notifications on for. Settings → Notifications →
  Phone notifications → "Only on your phone" (shown once a device is subscribed).
- **Quiet hours** 22:00–06:30 athlete-local (`rules.ts`). Email kinds still email
  but skip the phone (the morning brief is exempt, the athlete picked its hour).
  Push-only kinds return `quiet` without claiming the dedupe key, so the next
  sweep retries after 06:30 if the nudge is still fresh.
- **Daily cap**: 3 push-only nudges per local day (`DAILY_PUSH_CAP`), counted from
  `notification_log.channel = 'push'`. Device `tag` collapses repeats.
- `notification_log.channel` gained `push`; `payload` takes extra `meta` (the
  morning brief stores its readiness light there).

## Nudges (`server/services/notifications/nudges.ts`)

One sweep, task `notify:nudges` (`3,18,33,48 * * * *`), over athletes with a
subscribed device. Each candidate has its own freshness window and dedupe key.

| Kind | When | Dedupe | Opens |
|---|---|---|---|
| `feel_prompt` | debrief `ready`, no RPE/note, activity today/yesterday, written < 12 h ago. Also fired straight from `processDebrief` | `debrief:<externalId>` | `/activities/<id>#feel` (scrolls to the form) |
| `threshold_change` | pending `threshold_suggestions` row < 3 days old | `threshold:<metric>:<id>` | `/` (Home threshold panel) |
| `watch_check` | 19:00–22:00; tomorrow's structured session (has `workoutText`) not pushed (only for session types the athlete has pushed in this plan), changed since pushed, or intervals parsed it differently. Needs intervals connected and a push in the last 45 days | `watch-check:<tomorrow>` | `/plan` |
| `readiness_drop` | before 15:00; brief went out saying green (or no wellness), today's wellness synced after it, readiness now amber/red, state pending, a session still to do | `readiness:<date>` | `/` |

Preview / send: `npx tsx server/scripts/nudges.ts --user ID [--send] [--at ISO] [--only kind]`.

## Not built yet (next candidates)

Coach proposals / reply ready (#8), friends reactions + pairing confirmations
(#7, projected fields only), sync broken (#10), new PRs (#6), race countdown (#11),
an in-app inbox over `notification_log` (bell on Home).
