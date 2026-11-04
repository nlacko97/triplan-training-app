/**
 * Friends v1: pure, data-only helpers and API types shared by the server
 * (server/services/friends/*) and the UI (app/components/friends/*).
 *
 * PRIVACY (non-negotiable, see docs/plans/friends-v1.md):
 *   Friends never see HRV, sleep, resting HR, wellness, weight, cycle data,
 *   notebook notes, debriefs, RPE, the coach chat, the plan, maps or GPS.
 *   `sessions` level shows: sport, title, local date + time-of-day bucket,
 *   moving time, distance, device elevation, average pace / speed.
 *   `sessions_load` adds training load and IF.
 *   Average heart rate is never shared in v1.
 *   `none`: the friend is in your list but sees nothing.
 *
 * `projectActivity` is the ONLY place an activity payload is turned into
 * something a friend can read. It builds the result field by field from an
 * allow-list; it never spreads the payload.
 */
import { z } from 'zod'
import { parseWorkout } from './workout/parse'
import type { WorkoutSport } from './workout/types'

export const SHARE_LEVELS = ['none', 'sessions', 'sessions_load'] as const
export type ShareLevel = (typeof SHARE_LEVELS)[number]

export const shareLevelSchema = z.enum(SHARE_LEVELS)

export const SHARE_LEVEL_LABEL: Record<ShareLevel, string> = {
  none: 'Nothing',
  sessions: 'Sessions',
  sessions_load: 'Sessions + load',
}

export const SHARE_LEVEL_HELP: Record<ShareLevel, string> = {
  none: 'They stay on your list but see none of your activities.',
  sessions: 'Sport, title, date, time, distance, elevation and average pace or speed.',
  sessions_load: 'Everything in Sessions, plus training load and intensity (IF).',
}

export function levelRank(level: ShareLevel): number {
  return SHARE_LEVELS.indexOf(level)
}

/* ───────────────────────── activity projection ───────────────────────── */

export type TimeOfDay = 'morning' | 'afternoon' | 'evening'

/** "2026-11-01T07:30:00" (athlete-local ISO) → bucket. Null when unknown. */
export function timeOfDayBucket(startTimeLocal: string | null | undefined): TimeOfDay | null {
  const m = typeof startTimeLocal === 'string' ? /T(\d{2}):/.exec(startTimeLocal) : null
  if (!m) return null
  const h = Number(m[1])
  if (h < 12) return 'morning'
  if (h < 17) return 'afternoon'
  return 'evening'
}

/** What a friend may read about one activity. Nothing else ever leaves the server. */
export type SharedActivityFields = {
  sport: string
  title: string
  /** Athlete-local YYYY-MM-DD. */
  date: string
  timeOfDay: TimeOfDay | null
  movingTimeSec: number | null
  distanceM: number | null
  /** Watch (FIT) ascent only; intervals' own estimate over-reads and is not shared. */
  elevationGainM: number | null
  /** Moving average speed in m/s; the UI formats it as pace (run, swim) or km/h (bike). */
  avgSpeedMps: number | null
  /** `sessions_load` only. */
  trainingLoad: number | null
  /** `sessions_load` only. */
  intensity: number | null
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)

/**
 * Allow-list projection of a normalized activity payload. `level === 'none'`
 * returns null (nothing is shown at all).
 */
export function projectActivity(payload: Record<string, unknown>, level: ShareLevel): SharedActivityFields | null {
  if (level === 'none') return null
  const moving = num(payload.movingTimeSec) ?? num(payload.durationSec)
  const distance = num(payload.distanceM)
  const speed = moving && distance ? distance / moving : num(payload.avgSpeed)
  const out: SharedActivityFields = {
    sport: str(payload.sport) ?? 'other',
    title: str(payload.title) ?? 'Workout',
    date: str(payload.date) ?? '',
    timeOfDay: timeOfDayBucket(str(payload.startTime)),
    movingTimeSec: moving,
    distanceM: distance,
    elevationGainM: payload.elevationSource === 'device' ? num(payload.elevationGainM) : null,
    avgSpeedMps: speed,
    trainingLoad: null,
    intensity: null,
  }
  if (level === 'sessions_load') {
    out.trainingLoad = num(payload.trainingLoad)
    out.intensity = num(payload.intensity)
  }
  return out
}

/* ───────────────────────── API shapes ───────────────────────── */

export type FriendPerson = { id: string; name: string; image: string | null }

export type ApiFriend = FriendPerson & {
  /** Friendship row id (used by accept / remove / share routes). */
  friendshipId: number
  /** What I let them see of me. */
  iShare: ShareLevel
  /** What they let me see of them. */
  theyShare: ShareLevel
  since: string | null
}

export type ApiFriendRequest = FriendPerson & { friendshipId: number; requestedAt: string }

export type ApiFriendsList = {
  friends: ApiFriend[]
  incoming: ApiFriendRequest[]
  outgoing: ApiFriendRequest[]
}

export type ApiFeedItem = SharedActivityFields & {
  /** intervals_icu_workouts.id: the kudos key. */
  workoutId: number
  /** Look up in `ApiFeed.people` (avatars are sent once, not per row). */
  ownerId: string
  mine: boolean
  /** Only on my own rows (a friend can't open someone else's activity page). */
  externalId: string | null
  kudosCount: number
  kudosByMe: boolean
  /** Set when this activity was a shared "train with…" session. */
  together: { sharedSessionId: number; partnerIds: string[] } | null
}

export type ApiFeed = { items: ApiFeedItem[]; people: Record<string, FriendPerson>; nextBefore: string | null }

export type ApiInvite = { code: string; url: string }

export type ApiInviteInfo = {
  valid: boolean
  inviter: { firstName: string; image: string | null } | null
  /** Logged-in viewer already friends with the inviter (or is the inviter). */
  relation?: 'self' | 'friends' | null
}

export type ApiFriendsSummary = { incomingRequests: number; pendingInvites: number }

export type ApiKudosGivers = { count: number; names: string[] }

/* ───────────────────────── shared sessions ───────────────────────── */

export const SHARED_SPORTS = ['run', 'bike', 'swim'] as const
export type SharedSport = (typeof SHARED_SPORTS)[number]

export type ApiSharedParticipant = FriendPerson & { status: 'invited' | 'accepted' | 'declined'; isOwner: boolean }

export type ApiSharedSession = {
  id: number
  owner: FriendPerson
  sport: SharedSport
  title: string
  note: string | null
  date: string
  startTime: string | null
  location: string | null
  durationMin: number | null
  hasWorkout: boolean
  /** The workout in intervals.icu text (relative targets resolve per athlete). */
  workoutText: string | null
  participants: ApiSharedParticipant[]
  /** My status on it. */
  myStatus: 'invited' | 'accepted' | 'declined'
  iAmOwner: boolean
  /** Warnings from the absolute-target check, so the card can repeat them. */
  warnings: string[]
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD')

export const sharedSessionSourceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('none') }),
  z.object({ kind: z.literal('plan_session'), planSessionId: z.number().int().positive() }),
  z.object({ kind: z.literal('library'), workoutId: z.number().int().positive() }),
  /** A WorkoutSpec (shared/workout/spec.ts), checked and serialised on the server. */
  z.object({ kind: z.literal('spec'), spec: z.record(z.string(), z.unknown()) }),
])
export type SharedSessionSource = z.infer<typeof sharedSessionSourceSchema>

export const sharedSessionCreateSchema = z.object({
  sport: z.enum(SHARED_SPORTS),
  title: z.string().trim().min(2).max(120),
  note: z.string().trim().max(500).nullish(),
  date: isoDate,
  startTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must be HH:MM')
    .nullish(),
  location: z.string().trim().max(160).nullish(),
  durationMin: z.number().int().min(10).max(600).nullish(),
  source: sharedSessionSourceSchema.default({ kind: 'none' }),
  inviteeIds: z.array(z.string().min(1)).min(1).max(8),
})
export type SharedSessionCreateInput = z.infer<typeof sharedSessionCreateSchema>

export type ApiSharedSessionCreated = { session: ApiSharedSession; warnings: string[] }
export type ApiSharedSessionResponse = { session: ApiSharedSession; planSessionId: number | null; warnings: string[] }

/* ───────────────────────── absolute targets ───────────────────────── */

export const ABSOLUTE_TARGET_WARNING = 'Uses absolute targets: your friend gets the same numbers.'
export const RELATIVE_TARGET_HINT =
  'Targets in % of threshold (pace, FTP, LTHR) or zones resolve to each athlete’s own numbers.'

type StepLike = {
  power?: { units?: string }
  hr?: { units?: string }
  pace?: { units?: string }
  steps?: StepLike[]
}

/**
 * Which target kinds in a workout text are absolute (a fixed pace, watts):
 * the same numbers would land on a friend's watch. HR zones, %LTHR, %HR,
 * %FTP, %pace and zones are relative and resolve per athlete.
 */
export function findAbsoluteTargets(text: string | null | undefined, sport: WorkoutSport): Array<'pace' | 'power'> {
  if (!text?.trim()) return []
  const found = new Set<'pace' | 'power'>()
  const visit = (s: StepLike) => {
    if (s.power?.units === 'w') found.add('power')
    const p = s.pace?.units
    if (p && p !== '%pace' && p !== 'pace_zone') found.add('pace')
    s.steps?.forEach(visit)
  }
  parseWorkout(text, { sport }).doc.steps.forEach((s) => visit(s as StepLike))
  return [...found]
}

/** The warning(s) to show for a workout text; empty when everything is relative. */
export function absoluteTargetWarnings(text: string | null | undefined, sport: WorkoutSport): string[] {
  return findAbsoluteTargets(text, sport).length ? [ABSOLUTE_TARGET_WARNING] : []
}
