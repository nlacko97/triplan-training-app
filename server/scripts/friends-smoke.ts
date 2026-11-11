/**
 * End-to-end check of Friends v1 on the local DB, with the real services.
 *
 *   npx tsx server/scripts/friends-smoke.ts [--a <userId>] [--b <userId>] [--plan-date YYYY-MM-DD]
 *
 * Defaults: A = Laszlo (active plan 6), B = Emma (no active plan).
 * They are REAL athletes, so everything this creates is removed in `finally`
 * (friendship, invites, reactions, shared sessions, notification log rows, and the
 * plan sessions the run itself inserted), and the script prints a before/after
 * comparison of plan 6 and the social tables. No e-mail is sent: the API key
 * is cleared so the mailer only logs.
 */
import 'dotenv/config'

delete process.env.RESEND_API_KEY // never e-mail real athletes from a test
;(globalThis as Record<string, unknown>).createError = (o: { statusCode?: number; statusMessage?: string }) =>
  Object.assign(new Error(o.statusMessage ?? 'error'), o)

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(name)
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1]! : fallback
}

const A = arg('--a', '5HVcEhpsxKLS8gabSoKgGnkZvMXSwnAQ') // Laszlo
const B = arg('--b', '1RbFc5rmW626ctuzrRFbZ15Thbh9buex') // Emma
const PLAN_ID = Number(arg('--plan', '6'))

let failures = 0
function check(label: string, ok: boolean, detail?: unknown) {
  if (!ok) failures++
  console.log(`${ok ? '  ok ' : ' FAIL'}  ${label}${detail !== undefined ? `  → ${JSON.stringify(detail)}` : ''}`)
}

async function main() {
  const { and, eq, inArray, gte, or, sql } = await import('drizzle-orm')
  const { useDb, schema } = await import('../db/client')
  const db = useDb()
  const F = await import('../services/friends/friendships')
  const I = await import('../services/friends/invites')
  const Feed = await import('../services/friends/feed')
  const K = await import('../services/friends/reactions')
  const S = await import('../services/friends/sharedSessions')
  const { mergePlanSessions } = await import('../utils/plan-merge')
  const startedAt = new Date()

  /* ── snapshot ── */
  async function snapshot() {
    const sessions = await db.query.planSessions.findMany({ where: eq(schema.planSessions.planId, PLAN_ID) })
    const custom = await db.query.customWorkouts.findMany({ where: eq(schema.customWorkouts.planId, PLAN_ID) })
    const pushes = await db.query.workoutPushes.findMany({ where: inArray(schema.workoutPushes.userId, [A, B]) })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const count = async (t: any) => (await db.select({ n: sql<number>`count(*)::int` }).from(t))[0]!.n
    return {
      planSessions: sessions.map((s) => `${s.id}|${s.sessionKey}|${s.scheduledDate}|${s.title}|${JSON.stringify(s.target)}`).sort().join('\n'),
      customWorkouts: custom.map((c) => `${c.sessionKey}|${c.weekNumber}|${JSON.stringify(c.payload)}`).sort().join('\n'),
      pushes: pushes.length,
      friendships: await count(schema.friendships),
      invites: await count(schema.friendInvites),
      reactions: await count(schema.activityReactions),
      shared: await count(schema.sharedSessions),
      participants: await count(schema.sharedSessionParticipants),
      notifications: await count(schema.notificationLog),
      rate: await count(schema.rateLimitEvents),
    }
  }
  const before = await snapshot()
  console.log('before:', { ...before, planSessions: before.planSessions.split('\n').length, customWorkouts: before.customWorkouts.split('\n').length })

  const createdPlanSessions = new Set<number>()
  const track = (id: number | null | undefined) => id && createdPlanSessions.add(id)
  const effectivePlan = async () => {
    const rows = await db.query.planSessions.findMany({ where: eq(schema.planSessions.planId, PLAN_ID) })
    const overrides = await db.query.customWorkouts.findMany({ where: eq(schema.customWorkouts.planId, PLAN_ID) })
    return mergePlanSessions(rows, overrides, [])
  }

  // Start from a clean slate for this pair (there must be none; abort if a real friendship exists).
  // Checked BEFORE the try: its finally deletes the pair's friendship, shared sessions and
  // (via unfriend) reactions, so refusing inside it destroyed the real ones (9 Nov 2026).
  const pre = await F.findFriendship(A, B)
  if (pre) throw new Error(`A and B are already ${pre.status} friends: refusing to touch a real friendship. Pass --a/--b with two users who aren't friends.`)

  try {

    console.log('\n1. invite → redeem → friends')
    const invite = await I.createInvite(A)
    check('invite code ≥ 12 url-safe chars', /^[A-Za-z0-9_-]{12,}$/.test(invite.code), invite.code.length)
    const info = await I.inviteInfo(invite.code, null)
    check('public invite info is first name + avatar only', info.valid && Object.keys(info.inviter!).sort().join() === 'firstName,image', info.inviter)
    const red = await I.redeemInvite(invite.code, B)
    check('redeem creates an accepted friendship', (await F.areFriends(A, B)) === true, red)
    check('a multi-use link works for a second redeem', (await I.redeemInvite(invite.code, B)).alreadyFriends === true)
    let self = false
    try { await I.redeemInvite(invite.code, A) } catch { self = true }
    check('own invite cannot be redeemed', self)
    const emailInvite = await I.createInvite(A, 'Someone.New@Example.com')
    check('invited email may sign up', (await I.isInvitedEmail('someone.new@example.com')) === true)
    await I.redeemInvite(emailInvite.code, B)
    check('email invite is single-use once redeemed', (await I.isInvitedEmail('someone.new@example.com')) === false)
    let used = false
    try { await I.redeemInvite(emailInvite.code, B) } catch { used = true }
    check('second redeem of a single-use code fails', used)

    console.log('\n2. share levels in the feed (A looks at B)')
    await F.setMyShareLevel(B, A, 'sessions')
    const f1 = await Feed.visibleFriendActivities(A, { limit: 50 })
    const bItems1 = f1.items.filter((i) => i.ownerId === B)
    check('A sees B’s activities', bItems1.length > 0, bItems1.length)
    check('level sessions → no load, no IF', bItems1.every((i) => i.trainingLoad === null && i.intensity === null))
    const keys = Object.keys(bItems1[0] ?? {})
    console.log('     fields a friend gets:', keys.join(', '))
    check('no HR / RPE / notes in friend rows, and no activity link id', !keys.some((k) => /^(avgHr|maxHr|rpe|perceived|description|notes?|ctl|atl|tsb)$/i.test(k)) && bItems1.every((i) => i.externalId === null))
    check('the JSON a friend gets has none of the private values', !/avgHr|perceivedExertion|description|"hr/i.test(JSON.stringify(bItems1)))
    await F.setMyShareLevel(B, A, 'sessions_load')
    const f2 = await Feed.visibleFriendActivities(A, { limit: 50 })
    const bItems2 = f2.items.filter((i) => i.ownerId === B)
    check('level sessions_load → load appears', bItems2.some((i) => i.trainingLoad !== null), bItems2.find((i) => i.trainingLoad !== null)?.trainingLoad)
    await F.setMyShareLevel(B, A, 'none')
    const f3 = await Feed.visibleFriendActivities(A, { limit: 50 })
    check('level none → B vanishes from A’s feed', f3.items.every((i) => i.ownerId !== B))
    await F.setMyShareLevel(B, A, 'sessions')
    const own = f1.items.filter((i) => i.ownerId === A)
    check('A’s own rows are included, with link ids', own.length > 0 && own.every((i) => i.mine && i.externalId))
    if (f1.nextBefore) {
      const page2 = await Feed.visibleFriendActivities(A, { limit: 50, before: f1.nextBefore })
      check('paging returns older rows only', page2.items.every((i) => i.workoutId !== f1.items[0]!.workoutId) && (page2.items[0]?.date ?? '') <= (f1.items.at(-1)?.date ?? 'z'))
    }
    // The feed must come out of liveWorkouts: a tombstoned row never shows.
    const target = bItems1[0]!

    console.log('\n3. reactions')
    await K.giveReaction(A, target.workoutId)
    await K.giveReaction(A, target.workoutId) // idempotent
    const f4 = await Feed.visibleFriendActivities(A, { limit: 50 })
    const k = f4.items.find((i) => i.workoutId === target.workoutId)!
    check('reaction counted once, mine = nod', k.reactions.total === 1 && k.reactions.mine === 'nod' && k.reactions.fromIds[0] === A)
    await K.giveReaction(A, target.workoutId, 'fire')
    const f4b = await Feed.visibleFriendActivities(A, { limit: 50 })
    const kb = f4b.items.find((i) => i.workoutId === target.workoutId)!
    check('reacting again changes the kind, not the count', kb.reactions.total === 1 && kb.reactions.mine === 'fire' && kb.reactions.byKind.fire === 1)
    check('every friend row has highlights (array)', f4b.items.every((i) => Array.isArray(i.highlights)))
    const runs = await Feed.visibleFriendActivities(A, { limit: 50, sport: 'run' })
    check('sport filter returns only runs', runs.items.every((i) => i.sport === 'run'), runs.items.length)
    const bExternal = (await db.query.intervalsIcuWorkouts.findFirst({ where: eq(schema.intervalsIcuWorkouts.id, target.workoutId), columns: { externalId: true } }))!.externalId
    const givers = await K.reactionsOnMyActivity(B, bExternal)
    check('B sees who reacted (first names)', givers.total === 1 && givers.names[0] === 'Laszlo' && givers.byKind.fire === 1, givers)
    let ownReaction = false
    try { await K.giveReaction(A, own[0]!.workoutId) } catch { ownReaction = true }
    check('no reactions on your own activity', ownReaction)
    await F.setMyShareLevel(B, A, 'none')
    let hidden = false
    try { await K.giveReaction(A, bItems1[1]?.workoutId ?? target.workoutId) } catch { hidden = true }
    check('no reactions on what a friend shares nothing of', hidden)
    const pulseNone = await Feed.squadPulse(A, f1.items[0]!.date)
    check('pulse leaves out a friend who shares nothing', pulseNone.people.every((p) => p.id !== B))
    await F.setMyShareLevel(B, A, 'sessions')
    const pulse = await Feed.squadPulse(A, f1.items[0]!.date)
    check('pulse: viewer first, B included', pulse.people[0]?.id === A && pulse.people.some((p) => p.id === B), pulse.people.map((p) => [p.id.slice(0, 6), p.sessions]))
    check('pulse JSON has no private values', !/avgHr|perceivedExertion|description|hrv/i.test(JSON.stringify(pulse)))
    await K.removeReaction(A, target.workoutId)
    check('reaction removable', (await K.reactionsOnMyActivity(B, bExternal)).total === 0)

    console.log('\n4. A invites B (B has no active plan)')
    const planRows = await db.query.planSessions.findMany({ where: eq(schema.planSessions.planId, PLAN_ID) })
    const fromPlan =
      planRows.find((s) => s.type === 'run' && /\/km Pace/.test(String((s.target as { workoutText?: string }).workoutText)) && s.scheduledDate >= '2026-11-05') ??
      planRows.find((s) => s.type === 'run' && typeof (s.target as { workoutText?: string }).workoutText === 'string' && s.scheduledDate >= '2026-11-05')
    const bActivePlan = await db.query.trainingPlans.findFirst({ where: and(eq(schema.trainingPlans.userId, B), eq(schema.trainingPlans.status, 'active')) })
    check('B has no active plan (precondition)', !bActivePlan)
    if (fromPlan) {
      const a = await S.createSharedSession(A, {
        sport: 'run', title: 'Track with Emma', date: fromPlan.scheduledDate, startTime: '08:00', location: 'Track',
        source: { kind: 'plan_session', planSessionId: fromPlan.id }, inviteeIds: [B],
      })
      check('from a plan session: text copied, owner’s plan session linked, none added', a.session.hasWorkout && a.planSessionId === fromPlan.id)
      check('absolute pace in that plan session → warning (not an error)', a.warnings.some((w) => /absolute targets/i.test(w)), a.warnings)
      const ra = await S.respondSharedSession(B, a.session.id, true)
      check('B accepts with no plan: accepted, no plan row', ra.session.myStatus === 'accepted' && ra.planSessionId === null, ra.warnings)
      const cancelA = await S.cancelSharedSession(A, a.session.id)
      check('cancel leaves A’s pre-existing plan session alone', cancelA.removedPlanSessions === 0)
    } else {
      console.log('  (no run plan session with workout text found; skipping the from-plan case)')
    }

    const relSpec = (reps: number, low: number, high: number) => ({
      warmup: [{ cue: 'Warmup', seconds: 600, target: { unit: 'pct_threshold_pace', low: 75, high: 80 } }],
      main: [{ kind: 'repeat', label: 'Main set', reps, steps: [
        { cue: 'Hard', metres: 1000, target: { unit: 'pct_threshold_pace', low, high } },
        { cue: 'Jog', seconds: 90, target: { unit: 'pct_threshold_pace', low: 65, high: 70 } },
      ] }],
      cooldown: [{ cue: 'Cooldown', seconds: 600, target: { unit: 'pct_threshold_pace', low: 70, high: 75 } }],
    })
    const planDate = arg('--plan-date', '2026-11-10')
    const b1 = await S.createSharedSession(A, {
      sport: 'run', title: 'Threshold 5×1k together', date: planDate, startTime: '17:30', durationMin: 60,
      source: { kind: 'spec', spec: relSpec(5, 98, 102) }, inviteeIds: [B],
    })
    track(b1.planSessionId)
    check('relative targets → no absolute warning', !b1.warnings.some((w) => /absolute/i.test(w)), b1.warnings)
    const rb1 = await S.respondSharedSession(B, b1.session.id, true)
    check('B accepts: still no plan row for B', rb1.planSessionId === null && rb1.session.myStatus === 'accepted')
    const mine = await S.listSharedSessions(B)
    check('B sees it under upcoming', mine.upcoming.some((s) => s.id === b1.session.id))

    console.log('\n5. reverse: B invites A; A accepts into plan 6')
    const hardDate = arg('--hard-date', '2026-11-08') // day after the Sat key run: should trip the hard-day rule
    const c1 = await S.createSharedSession(B, {
      sport: 'run', title: 'Hard 6×1k with Emma', date: hardDate, startTime: '09:00', durationMin: 65,
      source: { kind: 'spec', spec: relSpec(6, 100, 104) }, inviteeIds: [A],
    })
    check('B (no plan) has no plan row', c1.planSessionId === null)
    const ra1 = await S.respondSharedSession(A, c1.session.id, true)
    track(ra1.planSessionId)
    check('A’s accept adds a custom plan session', !!ra1.planSessionId, ra1.planSessionId)
    const planNow = await effectivePlan()
    const added = planNow.find((s) => s.id === ra1.planSessionId)
    check('it is in the effective plan on that date with the shared id + title', added?.scheduledDate === hardDate && (added.target as { sharedSessionId?: number }).sharedSessionId === c1.session.id && /with Emma/.test(added.title), added && { title: added.title, date: added.scheduledDate })
    check('its target carries the workout text with relative targets', /Pace/.test(String((added?.target as { workoutText?: string })?.workoutText)), (added?.target as { workoutText?: string })?.workoutText?.split('\n').slice(0, 3))
    console.log('     warnings shown to A:', ra1.warnings)

    console.log('\n6. cancel: plan session soft-deleted')
    const planRowsBefore = (await db.query.planSessions.findMany({ where: eq(schema.planSessions.planId, PLAN_ID) })).length
    const cancel = await S.cancelSharedSession(B, c1.session.id)
    check('B cancels: A’s plan session removed from the effective plan', cancel.removedPlanSessions === 1 && !(await effectivePlan()).some((s) => s.id === ra1.planSessionId))
    const planRowsAfter = (await db.query.planSessions.findMany({ where: eq(schema.planSessions.planId, PLAN_ID) })).length
    check('…by soft delete: the row still exists', planRowsAfter === planRowsBefore && !!(await db.query.planSessions.findFirst({ where: eq(schema.planSessions.id, ra1.planSessionId!) })))
    const ovr = await db.query.customWorkouts.findFirst({ where: and(eq(schema.customWorkouts.planId, PLAN_ID), eq(schema.customWorkouts.sessionKey, added!.sessionKey)) })
    check('…with the {deleted:true} override', (ovr?.payload as { deleted?: boolean })?.deleted === true)

    console.log('\n7. A declines after accepting (D), and A cancels own session (B1)')
    const d = await S.createSharedSession(B, { sport: 'bike', title: 'Easy spin + coffee', date: '2026-11-12', startTime: '10:00', location: 'Cafe', durationMin: 120, source: { kind: 'none' }, inviteeIds: [A] })
    const rd = await S.respondSharedSession(A, d.session.id, true)
    track(rd.planSessionId)
    check('unstructured meet-up lands in A’s plan', !!rd.planSessionId)
    await S.respondSharedSession(A, d.session.id, false)
    check('declining soft-deletes it again', !(await effectivePlan()).some((s) => s.id === rd.planSessionId))
    const cancelB1 = await S.cancelSharedSession(A, b1.session.id)
    check('A cancels own session: its own plan row soft-deleted', cancelB1.removedPlanSessions === (b1.planSessionId ? 1 : 0), { had: b1.planSessionId })

    console.log('\n8. unfriend')
    await K.giveReaction(A, target.workoutId)
    const fr = (await F.listFriends(A)).friends.find((x) => x.id === B)!
    await F.removeFriend(A, fr.friendshipId)
    check('friendship row gone', !(await F.findFriendship(A, B)))
    check('reactions between them removed with it', (await K.reactionsOnMyActivity(B, bExternal)).total === 0)
    check('B vanishes from A’s feed', (await Feed.visibleFriendActivities(A, { limit: 50 })).items.every((i) => i.ownerId !== B))
  } finally {
    console.log('\ncleanup')
    const ss = await db.query.sharedSessions.findMany({ where: inArray(schema.sharedSessions.ownerId, [A, B]) })
    // Plan sessions this run inserted (hard-deleted here only because they are test rows) + their overrides.
    const myRows = createdPlanSessions.size
      ? await db.query.planSessions.findMany({ where: inArray(schema.planSessions.id, [...createdPlanSessions]) })
      : []
    for (const r of myRows) {
      await db.delete(schema.customWorkouts).where(and(eq(schema.customWorkouts.planId, r.planId), eq(schema.customWorkouts.sessionKey, r.sessionKey), eq(schema.customWorkouts.weekNumber, r.weekNumber)))
      await db.delete(schema.planSessions).where(eq(schema.planSessions.id, r.id))
    }
    if (ss.length) await db.delete(schema.sharedSessions).where(inArray(schema.sharedSessions.id, ss.map((s) => s.id)))
    const [x, y] = F.pairOf(A, B)
    await db.delete(schema.friendships).where(and(eq(schema.friendships.userA, x), eq(schema.friendships.userB, y)))
    await db.delete(schema.friendInvites).where(and(inArray(schema.friendInvites.inviterId, [A, B]), gte(schema.friendInvites.createdAt, startedAt)))
    await db.delete(schema.notificationLog).where(and(inArray(schema.notificationLog.userId, [A, B]), gte(schema.notificationLog.sentAt, startedAt), or(eq(schema.notificationLog.kind, 'friend_request'), eq(schema.notificationLog.kind, 'shared_session_invite'))))
    await db.delete(schema.rateLimitEvents).where(and(inArray(schema.rateLimitEvents.userId, [A, B]), eq(schema.rateLimitEvents.key, 'friend_invite')))

    const after = await snapshot()
    const b = { ...before }
    for (const key of Object.keys(b) as Array<keyof typeof b>) {
      check(`unchanged after cleanup: ${key}`, b[key] === after[key], b[key] === after[key] ? undefined : { before: String(b[key]).length > 60 ? 'differs' : b[key], after: String(after[key]).length > 60 ? 'differs' : after[key] })
    }
  }
  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED')
  process.exit(failures ? 1 : 0)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
