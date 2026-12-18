import { and, asc, desc, eq, gte, inArray, isNull } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { loadAthleteTimezone } from '../../utils/athlete-tz'
import { addDaysIso, localDateIso } from '../../utils/date-tz'
import { userLiveWorkouts } from '../../utils/workouts'
import { getReadinessToday } from '../adjust/service'
import type { AdjustSession, ReadinessTodayResponse } from '../adjust/types'
import { loadOwnLatLngs } from '../friends/route'
import { appUrl, getNotificationPrefs, notify, type NotifyResult } from '../notifications/send'
import {
  buildMorningBrief,
  summarizePendingDrafts,
  type BriefInput,
  type BriefSession,
  type MorningBrief,
  type PendingDraftSummary,
} from './build'
import { getLearnLibrary } from '../learn/library'
import { buildIndex } from '../learn/build'
import { IDEA_DAYS, ideaForDay } from '../../../shared/learn/idea'
import { fetchDayWeather } from './openMeteo'

/**
 * Morning brief: load → build (pure, build.ts) → notify. Scheduled every
 * 15 minutes; each athlete gets it once per local day, as soon as last
 * night's sleep has synced (so it lands around wake-up) and no later than
 * their chosen hour. See `briefDue`.
 */

export type WeatherPlace = { lat: number; lon: number; label: string; source: 'manual' | 'activity' }

/** Earliest the brief can go out, whatever the athlete picked. */
export const EARLIEST_HOUR = 5
/** After latestHour + this, the day's brief is skipped (a 14:00 "morning" email is noise). */
export const GRACE_HOURS = 2

export type DueReason = 'sleep_synced' | 'latest_hour' | 'too_early' | 'too_late' | 'waiting_for_sleep'

/**
 * Pure: should the brief go out now? It waits for the night's sleep/HRV to
 * sync (that is when the athlete is awake) inside [latest − 2 h, latest],
 * then goes at the latest hour regardless, and gives up GRACE_HOURS later.
 */
export function briefDue(localHour: number, latestHour: number, sleepSynced: boolean): { due: boolean; reason: DueReason } {
  const earliest = Math.max(EARLIEST_HOUR, latestHour - 2)
  if (localHour < earliest) return { due: false, reason: 'too_early' }
  if (localHour > latestHour + GRACE_HOURS) return { due: false, reason: 'too_late' }
  if (localHour >= latestHour) return { due: true, reason: 'latest_hour' }
  if (sleepSynced) return { due: true, reason: 'sleep_synced' }
  return { due: false, reason: 'waiting_for_sleep' }
}

export function localHourOf(at: Date, tz: string): number {
  const h = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(at)
  return Number(h)
}

export const dedupeKeyFor = (date: string) => `morning-brief:${date}`

// ── loading ───────────────────────────────────────────────────────────────

function targetLine(s: AdjustSession): string | null {
  const t = s.target ?? {}
  const parts = [t.zone, t.power, t.pacePerKm, t.heartRate].filter((x): x is string => !!x)
  return parts.length ? parts.join(' · ').slice(0, 140) : null
}

function toBriefSession(s: AdjustSession): BriefSession {
  return {
    title: s.title,
    type: s.type,
    durationMin: s.durationMin,
    description: s.description,
    target: targetLine(s),
    intensity: s.intensity,
    done: s.done,
  }
}

function briefReadiness(r: ReadinessTodayResponse): BriefInput['readiness'] {
  const m = r.metrics
  const usableProposal =
    r.state === 'pending' && r.proposal.kind !== 'none' && r.proposal.policy.approved && r.proposal.actions.length > 0
  const worst = [...r.rationale]
    .filter((x) => x.level === 'amber' || x.level === 'red')
    .sort((a, b) => b.points - a.points)[0]
  return {
    status: r.status,
    whyLine: r.whyLine,
    sleepHours: r.stale.wellnessIgnored ? null : m.sleepHours,
    hrvDeltaPct: r.stale.wellnessIgnored ? null : m.hrvDeltaPct,
    rhrDeltaPct: r.stale.wellnessIgnored ? null : m.rhrDeltaPct,
    tsb: m.tsb,
    staleSince: r.stale.hasWellness && r.stale.wellnessIgnored ? r.stale.asOfDate : null,
    proposal: usableProposal ? { headline: r.proposal.headline, summary: r.proposal.summary } : null,
    worstSignal: worst?.text ?? null,
  }
}

/**
 * The weather place: the athlete's pick in Settings, else the rounded (0.1°,
 * about 10 km) start of a recent outdoor session, stored so it is looked up
 * once. Rounded on purpose: a forecast doesn't need a front door.
 */
export async function resolveWeatherPlace(userId: string): Promise<WeatherPlace | null> {
  const db = useDb()
  const profile = await db.query.athleteProfiles.findFirst({ where: eq(schema.athleteProfiles.userId, userId) })
  const saved = profile?.payload.weatherPlace
  if (saved) return saved

  const since = addDaysIso(localDateIso(new Date(), 'UTC'), -60)
  const recent = await db.query.intervalsIcuWorkouts.findMany({
    where: and(userLiveWorkouts(userId), inArray(schema.intervalsIcuWorkouts.sportType, ['run', 'bike']), gte(schema.intervalsIcuWorkouts.workoutDate, since)),
    columns: { externalId: true, source: true, payload: true },
    orderBy: [desc(schema.intervalsIcuWorkouts.workoutDate)],
    limit: 6,
  })
  for (const w of recent) {
    if (w.payload.isTrainer === true) continue
    let pts: Array<[number, number]> | null = null
    try {
      pts = await loadOwnLatLngs(userId, w)
    } catch {
      continue
    }
    const first = pts?.[0]
    if (!first) continue
    const place: WeatherPlace = {
      lat: Math.round(first[0] * 10) / 10,
      lon: Math.round(first[1] * 10) / 10,
      label: 'Near your recent sessions',
      source: 'activity',
    }
    await saveWeatherPlace(userId, place)
    return place
  }
  return null
}

export async function saveWeatherPlace(userId: string, place: WeatherPlace | null): Promise<void> {
  const db = useDb()
  const profile = await db.query.athleteProfiles.findFirst({ where: eq(schema.athleteProfiles.userId, userId) })
  const payload = { ...(profile?.payload ?? {}), weatherPlace: place }
  await db
    .insert(schema.athleteProfiles)
    .values({ userId, payload, updatedAt: new Date() })
    .onConflictDoUpdate({ target: schema.athleteProfiles.userId, set: { payload, updatedAt: new Date() } })
}

async function sleepSyncedToday(userId: string, date: string): Promise<boolean> {
  const row = await useDb().query.intervalsIcuWellness.findFirst({
    where: and(eq(schema.intervalsIcuWellness.userId, userId), eq(schema.intervalsIcuWellness.entryDate, date)),
    columns: { payload: true },
  })
  const p = row?.payload ?? {}
  return p.sleepDurationSec != null || p.hrvRmssd != null || p.sleepScore != null
}

/** Learn's "one idea a day" for the first IDEA_DAYS days after sign-up; never blocks the brief. */
async function briefIdea(signupDate: string, date: string): Promise<BriefInput['idea']> {
  const day = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${signupDate}T00:00:00Z`)) / 86_400_000)
  if (day < 0 || day >= IDEA_DAYS) return null
  try {
    return ideaForDay(buildIndex(await getLearnLibrary()).articles, day)
  } catch (err) {
    console.warn('[morning-brief] learn idea unavailable', err instanceof Error ? err.message : err)
    return null
  }
}

/**
 * Open drafts on the active plan, summarized like the Plan page shows them (newest
 * per week): a session edit for this week is not "next week's draft" (Dec 18 2026). Plan weeks start at
 * `startDate + 7 × (week − 1)`, the same as `weekStartOf` in review/service.
 */
async function loadPendingDrafts(userId: string, today: string): Promise<PendingDraftSummary | null> {
  const db = useDb()
  const plan = await db.query.trainingPlans.findFirst({
    where: and(eq(schema.trainingPlans.userId, userId), eq(schema.trainingPlans.status, 'active')),
    columns: { id: true, startDate: true },
  })
  if (!plan) return null
  const rows = await db.query.planWeekDrafts.findMany({
    where: and(eq(schema.planWeekDrafts.planId, plan.id), eq(schema.planWeekDrafts.status, 'draft')),
    columns: { weekNumber: true, summary: true, createdAt: true },
  })
  return summarizePendingDrafts(
    rows.map((r) => ({
      kind: r.summary.kind === 'edit' ? 'edit' : 'week',
      weekOf: addDaysIso(plan.startDate, (r.weekNumber - 1) * 7),
      createdAt: r.createdAt.toISOString(),
    })),
    today,
  )
}

export type LoadedBrief = { input: BriefInput; tz: string; sleepSynced: boolean }

export async function loadBriefInput(userId: string, now = new Date()): Promise<LoadedBrief> {
  const db = useDb()
  const tz = await loadAthleteTimezone(userId)
  const date = localDateIso(now, tz)
  const yesterday = addDaysIso(date, -1)

  const [u, readiness, place, race, draft, debrief, sleepSynced] = await Promise.all([
    db.query.user.findFirst({ where: eq(schema.user.id, userId), columns: { name: true, createdAt: true } }),
    getReadinessToday(userId).catch((err) => {
      console.error('[morning-brief] readiness failed', userId, err)
      return null
    }),
    resolveWeatherPlace(userId).catch(() => null),
    db.query.races.findFirst({
      where: and(eq(schema.races.userId, userId), gte(schema.races.raceDate, date)),
      orderBy: [asc(schema.races.raceDate)],
    }),
    loadPendingDrafts(userId, date),
    db.query.activityDebriefs.findFirst({
      where: and(
        eq(schema.activityDebriefs.userId, userId),
        eq(schema.activityDebriefs.status, 'ready'),
        isNull(schema.activityDebriefs.feelRpe),
        isNull(schema.activityDebriefs.dismissedAt),
        eq(schema.activityDebriefs.activityDate, yesterday),
      ),
      columns: { externalId: true },
      orderBy: [desc(schema.activityDebriefs.createdAt)],
    }),
    sleepSyncedToday(userId, date),
  ])

  let debriefTitle: string | null = null
  if (debrief) {
    const w = await db.query.intervalsIcuWorkouts.findFirst({
      where: and(userLiveWorkouts(userId), eq(schema.intervalsIcuWorkouts.externalId, debrief.externalId)),
      columns: { payload: true },
    })
    debriefTitle = typeof w?.payload.title === 'string' ? w.payload.title : null
  }

  let weather: BriefInput['weather'] = null
  if (place) {
    try {
      weather = { place: place.label, day: await fetchDayWeather(place.lat, place.lon, tz, date) }
    } catch (err) {
      console.warn('[morning-brief] weather unavailable', err instanceof Error ? err.message : err)
    }
  }

  // After an applied readiness change the plan already shows the adjusted day.
  const sessions = readiness
    ? (readiness.state === 'applied' ? readiness.proposal.adjustedToday : readiness.todaySessions).map(toBriefSession)
    : []

  const input: BriefInput = {
    date,
    firstName: u?.name?.trim().split(/\s+/)[0] ?? null,
    baseUrl: appUrl('/'),
    nowHour: localHourOf(now, tz),
    readiness: readiness ? briefReadiness(readiness) : null,
    hasPlan: readiness?.hasPlan ?? false,
    sessions,
    weather,
    race: race
      ? {
          name: race.name,
          daysOut: Math.round((Date.parse(`${race.raceDate}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86_400_000),
        }
      : null,
    pending: { draft, debriefTitle },
    idea: u?.createdAt ? await briefIdea(localDateIso(u.createdAt, tz), date) : null,
  }
  return { input, tz, sleepSynced }
}

// ── sending ───────────────────────────────────────────────────────────────

export type BriefRunResult = {
  userId: string
  status: 'sent' | 'not_due' | 'already_sent' | 'nothing_to_say' | Exclude<NotifyResult, 'sent'>
  reason?: DueReason
  brief?: MorningBrief
}

/**
 * One athlete. `force` skips the time window and the once-a-day dedupe (the
 * Settings test button and the script); `dryRun` builds without sending.
 */
export async function runMorningBriefForUser(
  userId: string,
  opts: { now?: Date; force?: boolean; dryRun?: boolean } = {},
): Promise<BriefRunResult> {
  const now = opts.now ?? new Date()
  const db = useDb()

  if (!opts.force) {
    const prefs = await getNotificationPrefs(userId)
    if (!prefs.morningBrief) return { userId, status: 'opted_out' }
    const tz = await loadAthleteTimezone(userId)
    const date = localDateIso(now, tz)
    const sent = await db.query.notificationLog.findFirst({
      where: and(eq(schema.notificationLog.userId, userId), eq(schema.notificationLog.dedupeKey, dedupeKeyFor(date))),
      columns: { id: true },
    })
    if (sent) return { userId, status: 'already_sent' }
    // Cheap check first: the window, then (only inside it) the sleep sync.
    const hour = localHourOf(now, tz)
    const pre = briefDue(hour, prefs.morningBriefHour, true)
    if (!pre.due) return { userId, status: 'not_due', reason: pre.reason }
    const due = briefDue(hour, prefs.morningBriefHour, await sleepSyncedToday(userId, date))
    if (!due.due) return { userId, status: 'not_due', reason: due.reason }
  }

  const { input } = await loadBriefInput(userId, now)
  // A brand-new account with no plan and no wellness has nothing worth an email.
  if (!input.hasPlan && !input.readiness?.sleepHours && !input.readiness?.hrvDeltaPct && !opts.force) {
    return { userId, status: 'nothing_to_say' }
  }
  const brief = buildMorningBrief(input)
  if (opts.dryRun) return { userId, status: 'sent', brief }

  const result = await notify({
    userId,
    kind: 'morning_brief',
    dedupeKey: dedupeKeyFor(input.date),
    subject: brief.subject,
    text: brief.text,
    html: brief.html,
    href: brief.href,
    force: opts.force,
    ignorePrefs: opts.force,
    footer: 'Change the time or turn the morning brief off in Settings → Notifications.',
    push: { title: brief.subject, body: brief.preheader },
    // What the brief said, so a later wellness sync that turns the day amber can push (nudges.ts).
    meta: { readiness: input.readiness?.status ?? null },
  })
  return { userId, status: result === 'sent' ? 'sent' : result, brief }
}

/** Scheduled pass. Per-user errors are logged and never stop the loop. */
export async function runScheduledMorningBriefs(now = new Date()): Promise<{ sent: number; notDue: number; skipped: number; failed: number }> {
  const rows = await useDb().query.notificationPrefs.findMany({
    where: eq(schema.notificationPrefs.morningBrief, true),
    columns: { userId: true },
  })
  let sent = 0
  let notDue = 0
  let skipped = 0
  let failed = 0
  for (const { userId } of rows) {
    try {
      const r = await runMorningBriefForUser(userId, { now })
      if (r.status === 'sent') sent++
      else if (r.status === 'not_due') notDue++
      else if (r.status === 'failed') failed++
      else skipped++
    } catch (err) {
      failed++
      console.error('[notify:morning-brief] failed for user', userId, err)
    }
  }
  return { sent, notDue, skipped, failed }
}
