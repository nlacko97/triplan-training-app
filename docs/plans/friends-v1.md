# Friends v1: implementation plan

Feature wall card: `friends-and-shared-workouts`. Owner: one Sonnet session in its own worktree.

## Goal

Athletes in TriPlan already train together; Laszlo and Emma share track sessions and the Sunday ride. v1 makes that native:

1. **Friends** through invite links: mutual, revocable, with a per-friend sharing level.
2. A **friends timeline**: what your friends trained, with kudos.
3. **"Train with…"**: invite a friend to a session. One workout that resolves to each athlete's own pace and power, dropped into both plans.

Out of v1: the coach reconciling two plans, side-by-side recaps, groups or clubs, comments, and maps.

## What already exists

- Invite-only sign-up: `server/utils/signup-allowlist.ts` (`SIGNUP_ALLOWED_EMAILS`), checked in `server/utils/auth.ts` in better-auth's `databaseHooks.user.create.before` (async).
- Activities: `userLiveWorkouts(userId)` / `liveWorkouts()` (`server/utils/workouts.ts`). Garmin-only users are projected into the same table. Device duplicates are handled there; check that `computed.duplicateOf` rows don't show twice.
- Workout text: `shared/workout/parse.ts`, `resolve.ts`, `spec.ts`, `check.ts` (`checkWorkout` → `text`). Plan sessions keep the source of truth in `target.workoutText`.
- Adding a session to a plan: `server/api/plan/sessions/custom.post.ts` (inserts `plan_sessions` with `source = 'custom'`, `nextCustomSessionKey`, `resolveActivePlanId`). Factor the insert into a small service function so both that route and shared sessions can call it.
- Workout library: `workout_library` and `/workouts`. Push: `sendAndRecord` in `server/services/sync/workoutPush.ts`.
- Plan rules: `shared/planRules.ts` (hard-day stacking and load caps).
- Avatars: `app/components/ui/UserAvatar.vue`.
- Notifications (**new, already written**): `server/services/notifications/send.ts`. Use `notify()` with kinds `friend_request` and `shared_session_invite`. It respects the athlete's `friendEmail` preference and dedupes on `dedupeKey`.
- Tables (**already created**, migration 0017, schema in `server/db/schema/social.ts`, read its comments):
  - `friendships`: one row per pair, `user_a < user_b`, `status` pending|accepted, `a_shares` / `b_shares` each none|sessions|sessions_load.
  - `friend_invites`: `code`, optional `email`, `expires_at`, `used_by`.
  - `activity_kudos` (workout id + user).
  - `shared_sessions` (owner, sport, title, note, date, start_time, location, duration, `spec` jsonb, `workout_text`, status).
  - `shared_session_participants` (status invited|accepted|declined, `plan_session_id`).

Test users: Laszlo `5HVcEhpsxKLS8gabSoKgGnkZvMXSwnAQ` (admin, active plan 6), Emma `1RbFc5rmW626ctuzrRFbZ15Thbh9buex` (no active plan), Garmin-only `GarminOnlyTest000000000000000001`, New Bee `RvuPFeppw1FyeF7Pkmt5F4saNqp0M7bs`.

## Privacy rules (non-negotiable; put them in code comments and tests)

- Friends never see: HRV, sleep, resting HR, wellness, weight, cycle data, notebook notes, debriefs, RPE, the coach's chat, the plan, or maps and GPS.
- `sessions` level: sport, title, local date and time-of-day bucket, moving time, distance, device elevation, average pace or speed.
- `sessions_load` adds: training load and IF.
- Average HR is never shared in v1.
- `none`: the friend appears in your list but sees nothing from you.
- Every friend-facing query goes through **one** function, `visibleFriendActivities(viewerId, …)`. It applies the share level of the *owner* towards the *viewer*. Unit test it.

## Scope v1

### 1. Service layer: `server/services/friends/`

- `friendships.ts`: `pairOf(a, b)` (sorted), `listFriends(userId)` (accepted, pending incoming, pending outgoing, plus the share level each way), `requestFriend`, `acceptFriend`, `removeFriend` (deletes the row), `setMyShareLevel(userId, friendId, level)`, `areFriends`.
- `invites.ts`: `createInvite(inviterId, email?)`. The code is ≥ 12 url-safe random chars. Expiry is 14 days. A code with an email is single-use; a code without one is multi-use until it expires. `redeemInvite(code, userId)` creates an **accepted** friendship (opening the link counts as consent from both sides) and marks email invites used. `isInvitedEmail(email)` returns true for an unexpired, unused invite with that email.
- `feed.ts`: `visibleFriendActivities(viewerId, { before?, limit = 20 })` covers accepted friends with a share level other than `none`, plus the viewer's own activities. Results are newest first, with kudos count and `kudosByMe`, and project only the allowed fields.
- `kudos.ts`: `giveKudos` / `removeKudos`. Only allowed when the workout's owner is an accepted friend who shares at least `sessions` with the viewer.
- `sharedSessions.ts`:
  - `createSharedSession(ownerId, input, inviteeIds)` validates that every invitee is an accepted friend.
  - The workout comes from (a) an existing plan session of the owner (copy `target.workoutText`), (b) a library workout, or (c) none (an unstructured meet-up, e.g. "easy long ride, coffee stop").
  - Parse the text. If any step uses **absolute** targets (a fixed pace, watts or bpm), return a warning: "Uses absolute targets: your friend gets the same numbers". It must not be an error. Relative targets (% FTP, % threshold pace, HR zones) are what make it resolve per athlete; say so in the UI.
  - The owner becomes a participant with status `accepted`, and their plan session is linked if they started from one.
  - Notify each invitee with dedupe key `shared-session:${id}:${userId}`.
- `respondSharedSession(userId, id, accept)`. On accept, if the user has an active plan, insert a custom plan session on that date: `target.workoutText` = the shared text, `target.sharedSessionId` = id, title `"<title> with <owner first name>"`. Store `plan_session_id` and run the plan-rules check (`shared/planRules.ts`). If it creates a hard-day conflict, accept anyway but return the warning so the UI shows it. Without an active plan, the session is still accepted, shows on /friends, and offers "Push to my watch" via the existing workout push for that date, if the user has intervals.icu; otherwise just show it.
- `cancelSharedSession(ownerId, id)`. This **soft-deletes** the linked plan sessions using the `{deleted:true}` custom-workout override (`mergePlanSessions` convention). Never hard-delete plan rows. Participants who already logged the session keep it.

### 2. Sign-up through an invite

In the `user.create.before` hook in `server/utils/auth.ts`: allow sign-up when `isSignupAllowed(...)` **or** `await isInvitedEmail(email)`. Add a unit test for the combination. The register page keeps a `next` query param, so `/invite/<code>` → register → back to `/invite/<code>` → accept.

Add `/invite` to the onboarding gate exceptions in `app/middleware/onboarding.global.ts`, so a brand-new user can accept before finishing onboarding.

### 3. API: `server/api/friends/*`

All routes use `requireAuth`, and every body is zod-validated.
- `GET /api/friends`: lists (accepted, incoming, outgoing).
- `POST /api/friends/invites`, body `{ email? }`: returns `{ code, url }`. If the email belongs to an existing user, also create a pending request and `notify(friend_request)`. **The response must look the same either way**, so it never reveals whether an email has an account.
- `GET /api/friends/invites/[code]`: **public**. Returns the inviter's first name and avatar only, plus whether it's valid.
- `POST /api/friends/invites/[code]/redeem`.
- `POST /api/friends/[id]/accept`, `DELETE /api/friends/[id]`, `PUT /api/friends/[id]/share` with body `{ level }`.
- `GET /api/friends/feed?before=`.
- `POST /api/friends/kudos/[workoutId]` and `DELETE /api/friends/kudos/[workoutId]`.
- `GET /api/friends/sessions`: upcoming shared sessions, mine and invites.
- `POST /api/friends/sessions`, `POST /api/friends/sessions/[id]/respond`, `DELETE /api/friends/sessions/[id]`.
- `GET /api/friends/summary`: counts for Home, `{ incomingRequests, pendingInvites }`.

### 4. UI

Load the `frontend-design` skill first. Use the app's tokens and `app/utils/sport.ts`; it must work in dark mode.
- **`/friends`** page with three tabs:
  - **Timeline** (default): activity cards with a sport icon or colour bar, name and avatar, a relative time, a big primary metric, two small secondary ones, and a kudos button (an optimistic toggle with a small animation). Shared sessions get a "together" chip that shows both avatars. Paging uses infinite scroll or "Load more".
  - **Friends**: an invite card (copy link, or enter an email), incoming requests (Accept / Decline), and the friends list. Each friend has a share-level select ("What <name> sees: Nothing / Sessions / Sessions + load") and Remove, using `useConfirm()`.
  - **Together**: upcoming shared sessions and invites (Accept / Decline), and a "New session" sheet: sport, date, time, place, note, workout source (from my plan / library / none), and friends to invite. It shows the absolute-target warning.
- **Empty states** matter, since every new user starts here with zero friends: an illustration-free, friendly card that explains "Invite a training partner" with the copy-link button front and centre.
- **`/invite/[code]`** page: public when logged out, showing "<Name> invited you to train together on TriPlan" with Sign up / Log in. Logged in, it shows "Add <Name> as a friend", and after accepting goes to `/friends`.
- **Plan page**: add a "Train with a friend…" action to the session menu or sheet, opening the New-session sheet prefilled from that session. Find the session action menu in `app/components/plan/` and keep the edit small.
- Plan session cards whose `target.sharedSessionId` is set show the partner's avatar.
- **Own activity page** (`app/pages/activities/[id].vue`): one small row "👏 Emma and 2 others", only when kudos exist. Keep the insertion self-contained, as a `KudosRow.vue` component.
- **Nav**: add `{ to: '/friends', label: 'Friends' }` to `secondaryNavItems` in `app/components/ui/nav-items.ts`, with a two-person icon in the existing path style.
- **Home**: in the `inbox` computed in `app/pages/index.vue`, add **one** block that pushes an item for incoming friend requests and session invites (from `/api/friends/summary`). Add `'friends'` to the `InboxItem.icon` union in `app/components/home/format.ts` and draw it in `Inbox.vue`. Those are the only Home edits; two other sessions also make small edits there.

## Non-goals (v1)

- The coach proposing swaps for both athletes, side-by-side or time-aligned recaps, comments, groups or squads, user search, maps.
- Push notifications; email only, through `notify()`.

## Rules for this parallel session

Two other sessions are working at the same time (Sunday re-plan, Season Wrapped), each in its own worktree.

- **Don't generate or edit migrations, and don't edit `server/db/schema/*`.** The tables exist. If you need a column, stop and say so in your final report.
- Don't edit `package.json`, `nuxt.config.ts`, the settings pages, `CLAUDE.md`, or `app/components/plan/week/Fill.vue`. The Sunday session owns the friend-email switch in Settings.
- You own: `server/services/friends/*`, `server/api/friends/*`, `app/pages/friends/*`, `app/pages/invite/*`, `app/components/friends/*`, the nav item, the `auth.ts` hook change, the onboarding-gate exception, the KudosRow insertion, the "Train with…" plan action, and the one inbox block on Home.
- Follow CLAUDE.md conventions: `userLiveWorkouts`, never hard-delete plan sessions (`{deleted:true}` override), athlete-local dates, colour tokens, `useConfirm`, `useAsyncData` hydration, and workout text only through parse/check (never hand-written).

## Verification (definition of done)

1. `npx vitest run`, `npx nuxt typecheck` (0 `error TS`) and `npx eslint app server shared` (0 errors) are all green. New unit tests cover `pairOf`, share-level projection (each level hides exactly what it should), invite single-use vs multi-use and expiry, the allowlist-or-invite sign-up rule, and the absolute-target warning.
2. Scripted end-to-end on the local DB (a `server/scripts/friends-smoke.ts` is fine):
   - Laszlo creates an invite and Emma redeems it, which makes them friends.
   - Emma sets her level to `sessions`. Laszlo's feed shows Emma's activities without load; switch her to `sessions_load` and load appears.
   - Laszlo gives kudos.
   - Laszlo creates a shared run session from one of his plan sessions with % threshold targets and invites Emma. Emma accepts (no active plan → no plan row, still accepted).
   - Then reverse it: Emma invites Laszlo, he accepts, and a custom plan session appears in plan 6 on that date.
   - Laszlo cancels it, and the plan session is soft-deleted.
   - **Clean up afterwards**: delete the test friendship, invites, kudos and shared sessions, and confirm plan 6 shows nothing extra. Laszlo and Emma are real users.
3. UI smoke test (CLAUDE.md "Verifying UI changes", `docs/AUDIT_2026-10.md` §5): screenshot `/friends` (all three tabs, including the empty state with a user with no friends), `/invite/<code>` logged out and logged in, and the plan "Train with…" sheet, in light desktop and dark 390px. No console errors, hydration warnings or horizontal overflow.
4. Commit on your branch. Don't push or merge.

## CLAUDE.md notes (fill in at the end)

Write here the 3–6 lines that should go into CLAUDE.md (privacy rule, service entry points). The main session merges them.
- **Friends (privacy rule).** A friend never sees HRV, sleep, resting HR, wellness, weight, cycle, notes, debriefs, RPE, coach chat, the plan, maps or GPS, and never average HR. Every friend-facing read of another athlete's activities goes through `visibleFriendActivities(viewerId, …)` (`server/services/friends/feed.ts`): it applies the *owner's* share level towards the viewer (`friendships.a_shares/b_shares`) and projects each row with the allow-list `projectActivity` (`shared/friends.ts`; `sessions` = sport/title/date/time-of-day/moving time/distance/device elevation/avg speed, `sessions_load` adds load + IF). Never spread an activity payload into a friend response. Tests: `tests/unit/friends.test.ts`; end-to-end: `server/scripts/friends-smoke.ts` (cleans up after itself) and `server/scripts/friends-ui-smoke.mjs`.
- **Friends services** live in `server/services/friends/`: `friendships.ts` (`pairOf`, request/accept/remove, share level), `invites.ts` (14-day codes; an email code is single-use and also lets that address sign up via `signupPermitted(allowlist OR invite)` in the auth hook; the public `GET /api/friends/invites/[code]` returns first name + avatar only), `kudos.ts` (only on a friend who shares ≥ `sessions`), `sharedSessions.ts`. Invite creation never reveals whether an email has an account.
- **Shared sessions ("train with…")**: one workout as intervals text with *relative* targets resolves per athlete. Absolute targets (fixed pace/watts) only warn (`findAbsoluteTargets`, `shared/friends.ts`). Accepting adds a custom plan session through `insertCustomSession` (`server/services/plan/customSession.ts`, also used by `custom.post.ts`) with `target.sharedSessionId`, then judges the week with `evaluateWeek` (conflicts are warnings, never blocks). Cancelling or declining soft-deletes via the `{deleted:true}` override and keeps anything already logged; never hard-delete.
- **UI**: `/friends` (`?tab=timeline|friends|together`), `/invite/[code]` (public, layout `auth`, exempt from the onboarding gate), `app/components/friends/*`; "Train with a friend…" is in the session menus (`plan/SessionCard.vue`, `plan/focus/Session.vue`); Home gets one inbox row (`useFriendsSummary`); `KudosRow` on the activity page. Friend feeds send avatars once in `people`, not per row.
