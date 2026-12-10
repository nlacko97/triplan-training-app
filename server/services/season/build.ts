import { addDays, isoDate, parseISO } from '../plan/date'
import { outlineWeekLoads, plannedLoadByDay, projectionBasisLabel, projectRaceFitness, type ProjectionResult } from '../insights/projection'
import {
  buildFitnessSeries,
  fitnessInputsFromRows,
  type FitnessAnchor,
  type FitnessPoint,
} from '../insights/fitness'
import {
  computeReadinessDetail,
  READINESS_HISTORY_DAYS,
  type ReadinessInput,
} from '~~/shared/readiness'
import {
  SEASON_SPORTS,
  type HrvStatus,
  type SeasonActivity,
  type SeasonDay,
  type SeasonMarker,
  type SeasonPhase,
  type SeasonPhaseBand,
  type SeasonPlannedSession,
  type SeasonRace,
  type SeasonResponse,
  type SeasonSport,
  type SeasonWeek,
  type SportNumbers,
} from './types'

/**
 * Pure aggregation for the Season river. The loader (load.ts) fetches rows;
 * everything here is deterministic so it can be unit-tested without a DB.
 *
 *   window   plan start (or 12 weeks back, whichever is earlier) → target race
 *   days     dense per-day planned vs actual, CTL/ATL/TSB (+ projection), HRV
 *   weeks    Monday-based aggregates of the same, for zoomed-out rendering
 */

export const SEASON_HISTORY_DAYS = 84
/** Default cap on how far back the river reaches (an explicit `history` may go further). */
export const SEASON_MAX_HISTORY_DAYS = 365
/** Absolute cap, however much history the user asks for. */
export const SEASON_HARD_MAX_HISTORY_DAYS = 1095
/** Lead-up shown before a selected race that falls outside the window. */
export const SEASON_RACE_LEAD_DAYS = 84
/** Look-ahead when no future race anchors the end of the season. */
export const SEASON_DEFAULT_LOOKAHEAD_DAYS = 28
/** Padding after the target race so its flag isn't glued to the edge. */
export const SEASON_RACE_PAD_DAYS = 3
/** Fallback load per minute (~60 TSS/h) when there's no recent history. */
export const DEFAULT_LOAD_PER_MIN = 1

export type SeasonPlanInput = { id: number; name: string; startDate: string; endDate: string }
export type SeasonPlanWeekInput = { weekNumber: number; phase: string; targetLoad: number | null }
/** An archived plan, with `plan.endDate` already clipped to where a newer plan took over (see planSegments). */
export type SeasonPastPlanInput = { plan: SeasonPlanInput; weeks: SeasonPlanWeekInput[] }
export type SeasonPlannedInput = {
  /** Archived plans only — the active plan's sessions leave it unset. */
  planId?: number
  sessionKey: string
  weekNumber: number
  scheduledDate: string
  type: string
  title: string
  durationMin: number | null
}
export type SeasonActivityInput = {
  externalId: string
  date: string
  sport: string
  title?: string | null
  durationSec?: number | null
  distanceM?: number | null
  trainingLoad?: number | null
  ctl?: number | null
  atl?: number | null
}
export type SeasonRaceInput = { id: number; name: string; raceDate: string; distance: string }

export type BuildSeasonInput = {
  today: string
  plan: SeasonPlanInput | null
  planWeeks: SeasonPlanWeekInput[]
  /** Effective (merged) plan sessions — see server/utils/plan-merge.ts. */
  planned: SeasonPlannedInput[]
  /** `${sessionKey}:${weekNumber}` → log status. */
  logs?: Map<string, 'completed' | 'skipped'>
  /** `${sessionKey}:${weekNumber}` → matched workout externalId. */
  matches?: Map<string, string>
  races: SeasonRaceInput[]
  /** Priorities from the active plan's plan_races. */
  planRaces: Array<{ raceId: number; priority: string }>
  /** Priorities from archived plans, used only to label races the active plan doesn't list. */
  pastPlanRaces?: Array<{ raceId: number; priority: string }>
  /** Archived plans whose weeks fall in the window (phases, planned sessions, week numbers). */
  pastPlans?: SeasonPastPlanInput[]
  /** Race picked on the page. */
  selectedRaceId?: number | null
  /** How far back the user asked to see (days). */
  historyDays?: number
  /** Activities from at least `start − 42d` (fitness seed) to today. */
  activities: SeasonActivityInput[]
  /** Wellness rows from at least `start − READINESS_HISTORY_DAYS` to today. */
  wellness: Array<{ date: string; payload: Record<string, unknown> | null | undefined }>
  /** CTL/ATL at the end of `start − 43d` for athletes without intervals anchors (loadColdStartSeed). */
  fitnessSeed?: FitnessAnchor | null
}

const DAY_MS = 86_400_000
const isoAdd = (iso: string, days: number) => isoDate(addDays(parseISO(iso), days))
const daysBetween = (a: string, b: string) =>
  Math.round((parseISO(b).getTime() - parseISO(a).getTime()) / DAY_MS)
const minIso = (...xs: string[]) => xs.reduce((m, x) => (x < m ? x : m))
const maxIso = (...xs: string[]) => xs.reduce((m, x) => (x > m ? x : m))
const round1 = (v: number) => Math.round(v * 10) / 10

function num(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v)
  return null
}

/** Key a planned session is matched on in `logs` / `matches`; archived plans are namespaced so keys can't collide. */
export function plannedKey(s: { planId?: number; sessionKey: string; weekNumber: number }): string {
  const k = `${s.sessionKey}:${s.weekNumber}`
  return s.planId === undefined ? k : `p${s.planId}:${k}`
}

export function emptySports(): SportNumbers {
  return { swim: 0, bike: 0, run: 0, strength: 0, other: 0 }
}

export function foldSport(sport: string | null | undefined): SeasonSport {
  return (SEASON_SPORTS as readonly string[]).includes(sport ?? '')
    ? (sport as SeasonSport)
    : 'other'
}

/** Monday (ISO week start) of a YYYY-MM-DD date. */
export function mondayOf(iso: string): string {
  const js = parseISO(iso).getUTCDay() // 0 = Sun
  return isoAdd(iso, -((js + 6) % 7))
}

const PHASES: readonly SeasonPhase[] = ['base', 'build', 'peak', 'taper', 'race', 'recovery']
const asPhase = (p: string): SeasonPhase | null =>
  (PHASES as readonly string[]).includes(p) ? (p as SeasonPhase) : null

/* ───────────────────────────── window ───────────────────────────── */

/**
 * Races with plan priority, sorted by date, plus the season's target: the
 * earliest upcoming A race of the active plan, else the last upcoming race
 * of any kind. `pastPriorities` (archived plans) only label races the active
 * plan doesn't list, so a past A race shows its flag but never becomes the target.
 */
export function resolveRaces(
  races: SeasonRaceInput[],
  planRaces: BuildSeasonInput['planRaces'],
  today: string,
  opts: { selectedId?: number | null; pastPriorities?: BuildSeasonInput['planRaces'] } = {},
): { races: SeasonRace[]; target: SeasonRace | null; selected: SeasonRace | null } {
  const prio = new Map(planRaces.map((p) => [p.raceId, p.priority]))
  const past = new Map((opts.pastPriorities ?? []).map((p) => [p.raceId, p.priority]))
  const asPriority = (p: string | undefined) => (p === 'A' || p === 'B' || p === 'C' ? p : null)
  const out: SeasonRace[] = races
    .map((r): SeasonRace => ({
      id: r.id,
      name: r.name,
      date: r.raceDate,
      distance: r.distance,
      priority: asPriority(prio.get(r.id)) ?? asPriority(past.get(r.id)),
      isTarget: false,
      isSelected: r.id === opts.selectedId,
    }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)
  const upcoming = out.filter((r) => r.date >= today)
  const target =
    upcoming.find((r) => prio.get(r.id) === 'A') ?? upcoming[upcoming.length - 1] ?? null
  if (target) target.isTarget = true
  return { races: out, target, selected: out.find((r) => r.isSelected) ?? null }
}

/**
 * Archived plans are iterations of the same season (regenerated, replaced),
 * so they overlap. A plan is only trusted until a later-created plan that
 * overlaps it starts; its `endDate` is clipped to the day before. Plans fully
 * replaced from their own start day drop out. Newest plans win.
 */
export function planSegments<
  T extends { id: number; startDate: string; endDate: string; createdAt: number },
>(archived: T[], all: Array<{ id: number; startDate: string; endDate: string; createdAt: number }>): T[] {
  const out: T[] = []
  for (const p of archived) {
    let until = p.endDate
    let cut = false
    for (const q of all) {
      if (q.id === p.id || q.createdAt <= p.createdAt) continue
      if (q.endDate < p.startDate || q.startDate > p.endDate) continue
      if (q.startDate <= p.startDate) {
        cut = true
        until = isoAdd(p.startDate, -1)
        break
      }
      const dayBefore = isoAdd(q.startDate, -1)
      if (dayBefore < until) until = dayBefore
    }
    if (cut || until < p.startDate) continue
    out.push({ ...p, endDate: until })
  }
  return out
}

export function seasonWindow(args: {
  today: string
  plan: SeasonPlanInput | null
  target: SeasonRace | null
  /** History the user asked for (days back); defaults to 12 weeks. */
  historyDays?: number
  /** Picked race: always inside the window, with its lead-up. */
  selected?: SeasonRace | null
}): { start: string; end: string } {
  const { today, plan, target, selected } = args
  const history = Math.min(args.historyDays ?? SEASON_HISTORY_DAYS, SEASON_HARD_MAX_HISTORY_DAYS)
  const floor = isoAdd(today, -Math.max(SEASON_MAX_HISTORY_DAYS, history))
  const back = isoAdd(today, -history)
  let start = maxIso(floor, plan ? minIso(plan.startDate, back) : back)
  let end = isoAdd(today, SEASON_DEFAULT_LOOKAHEAD_DAYS)
  if (plan && plan.endDate > end) end = plan.endDate
  if (target) end = maxIso(isoAdd(target.date, SEASON_RACE_PAD_DAYS), plan?.endDate ?? target.date)
  if (selected) {
    start = minIso(start, maxIso(isoAdd(today, -SEASON_HARD_MAX_HISTORY_DAYS), isoAdd(selected.date, -SEASON_RACE_LEAD_DAYS)))
    end = maxIso(end, isoAdd(selected.date, SEASON_RACE_PAD_DAYS))
  }
  return { start, end }
}

/* ───────────────────────────── helpers ───────────────────────────── */

/** Recent load per minute of training (12 weeks), clamped to a sane band. */
export function loadPerMinute(activities: SeasonActivityInput[], today: string): number {
  const from = isoAdd(today, -SEASON_HISTORY_DAYS)
  let load = 0
  let min = 0
  for (const a of activities) {
    if (a.date < from || a.date > today) continue
    const l = num(a.trainingLoad)
    const s = num(a.durationSec)
    if (l === null || s === null || l <= 0 || s <= 0) continue
    load += l
    min += s / 60
  }
  if (min < 60) return DEFAULT_LOAD_PER_MIN
  return Math.round(Math.min(2, Math.max(0.4, load / min)) * 1000) / 1000
}

/** Collapse consecutive same-phase plan weeks into dated bands. */
export function phaseBands(plan: SeasonPlanInput | null, weeks: SeasonPlanWeekInput[]): SeasonPhaseBand[] {
  if (!plan) return []
  const out: SeasonPhaseBand[] = []
  for (const w of [...weeks].sort((a, b) => a.weekNumber - b.weekNumber)) {
    const phase = asPhase(w.phase)
    if (!phase) continue
    const start = isoAdd(plan.startDate, (w.weekNumber - 1) * 7)
    if (start > plan.endDate) continue
    const end = minIso(isoAdd(start, 6), plan.endDate)
    const last = out[out.length - 1]
    if (last && last.phase === phase && last.toWeek === w.weekNumber - 1) {
      last.end = end
      last.toWeek = w.weekNumber
    } else {
      out.push({ phase, start, end, fromWeek: w.weekNumber, toWeek: w.weekNumber })
    }
  }
  return out
}

const TEST_RE = /\b(test|time[- ]trial|tt|css|ftp|critical speed|cp\d*)\b/i
const KEY_RE = /\b(race[- ]?sim(ulation)?|race rehearsal|dress rehearsal|brick)\b/i
/** Long sessions that count as "key" without any title hint. */
export const KEY_SESSION_MIN = 180

export function plannedMarker(s: SeasonPlannedInput): SeasonMarker | null {
  if (s.type === 'rest') return null
  if (s.type === 'test' || TEST_RE.test(s.title))
    return { date: s.scheduledDate, kind: 'test', label: s.title, source: 'planned' }
  if (s.type === 'brick' || KEY_RE.test(s.title) || (s.durationMin ?? 0) >= KEY_SESSION_MIN)
    return { date: s.scheduledDate, kind: 'key', label: s.title, source: 'planned' }
  return null
}

export function activityMarker(a: SeasonActivityInput): SeasonMarker | null {
  const title = a.title ?? ''
  if (!title || !TEST_RE.test(title)) return null
  return { date: a.date, kind: 'test', label: title, source: 'actual' }
}

function toReadinessInput(date: string, p: Record<string, unknown>): ReadinessInput {
  return {
    date,
    hrvRmssd: num(p.hrvRmssd),
    restingHr: num(p.restingHr),
    sleepScore: num(p.sleepScore),
    sleepDurationSec: num(p.sleepDurationSec),
  }
}

/**
 * HRV status per wellness day in [from, to], using the same rolling-vs-
 * baseline model as the Health page (shared/readiness.ts). Each day only
 * sees history up to itself.
 */
export function hrvStatusByDay(
  wellness: BuildSeasonInput['wellness'],
  from: string,
  to: string,
): Map<string, { hrv: number; status: HrvStatus | null }> {
  const entries = wellness
    .map((w) => toReadinessInput(w.date.slice(0, 10), (w.payload ?? {}) as Record<string, unknown>))
    .sort((a, b) => a.date!.localeCompare(b.date!))
  const out = new Map<string, { hrv: number; status: HrvStatus | null }>()
  let lo = 0
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]!
    const d = e.date!
    if (d < from || d > to || e.hrvRmssd === null) continue
    const earliest = isoAdd(d, -(READINESS_HISTORY_DAYS - 1))
    while (lo < i && entries[lo]!.date! < earliest) lo++
    // Only HRV matters for the status — strip other signals so the anchor is
    // always this day.
    const slice = entries.slice(lo, i + 1).map((x) => ({ ...x, restingHr: null, sleepScore: null, sleepDurationSec: null }))
    const s = computeReadinessDetail(slice, { today: d }).components.hrv.status
    out.set(d, {
      hrv: e.hrvRmssd,
      status: s === 'below' ? 'low' : s === 'above' ? 'high' : s === 'normal' ? 'normal' : null,
    })
  }
  return out
}

/* ───────────────────────────── build ───────────────────────────── */

export function buildSeason(input: BuildSeasonInput): SeasonResponse {
  const { today, plan } = input
  const { races, target, selected } = resolveRaces(input.races, input.planRaces, today, {
    selectedId: input.selectedRaceId,
    pastPriorities: input.pastPlanRaces,
  })
  const { start, end } = seasonWindow({ today, plan, target, historyDays: input.historyDays, selected })
  const lpm = loadPerMinute(input.activities, today)

  /* planned per day */
  const plannedMinByDay = new Map<string, number>()
  const planned: SeasonPlannedSession[] = []
  const markers: SeasonMarker[] = []
  for (const s of input.planned) {
    if (s.scheduledDate < start || s.scheduledDate > end) continue
    const key = plannedKey(s)
    planned.push({
      key,
      date: s.scheduledDate,
      weekNumber: s.weekNumber,
      type: s.type,
      title: s.title,
      durationMin: s.durationMin,
      externalId: input.matches?.get(key) ?? null,
      status: input.logs?.get(key) ?? null,
    })
    if (s.type !== 'rest' && s.durationMin)
      plannedMinByDay.set(s.scheduledDate, (plannedMinByDay.get(s.scheduledDate) ?? 0) + s.durationMin)
    const m = plannedMarker(s)
    if (m) markers.push(m)
  }

  /* actual per day */
  const loadByDay = new Map<string, SportNumbers>()
  const minByDay = new Map<string, SportNumbers>()
  const activities: SeasonActivity[] = []
  for (const a of input.activities) {
    if (!a.date || a.date < start || a.date > today) continue
    const sport = foldSport(a.sport)
    const l = num(a.trainingLoad) ?? 0
    const sec = num(a.durationSec) ?? 0
    const ld = loadByDay.get(a.date) ?? emptySports()
    ld[sport] += l
    loadByDay.set(a.date, ld)
    const md = minByDay.get(a.date) ?? emptySports()
    md[sport] += sec / 60
    minByDay.set(a.date, md)
    activities.push({
      externalId: a.externalId,
      date: a.date,
      sport: a.sport,
      title: a.title ?? '',
      durationMin: sec > 0 ? Math.round(sec / 60) : null,
      distanceKm: num(a.distanceM) ? Math.round(num(a.distanceM)! / 100) / 10 : null,
      load: num(a.trainingLoad) !== null ? Math.round(num(a.trainingLoad)!) : null,
    })
    const m = activityMarker(a)
    if (m && !markers.some((x) => x.date === m.date && x.kind === 'test')) markers.push(m)
  }
  activities.sort((a, b) => a.date.localeCompare(b.date))
  markers.sort((a, b) => a.date.localeCompare(b.date))

  /* fitness: shared series to today, projection to the end */
  const inputs = fitnessInputsFromRows(
    input.activities.map((a) => ({
      date: a.date,
      trainingLoad: num(a.trainingLoad),
      ctl: num(a.ctl),
      atl: num(a.atl),
    })),
    input.wellness,
  )
  const seedFrom = isoAdd(start, -42)
  const history = buildFitnessSeries({ startDate: seedFrom, endDate: today, inputs, seed: input.fitnessSeed })
  const fitnessByDay = new Map<string, FitnessPoint>(history.map((p) => [p.date, p]))
  const last = history[history.length - 1]
  let projection: ProjectionResult | null = null
  if (last && end > last.date) {
    projection = projectRaceFitness({
      seed: last,
      endDate: end,
      dailyLoad: inputs.dailyLoad,
      plannedLoadByDay: plannedLoadByDay(
        input.planned.map((s) => ({ scheduledDate: s.scheduledDate, type: s.type, durationMin: s.durationMin })),
        lpm,
      ),
      planWindow: plan ? { startDate: plan.startDate, endDate: plan.endDate } : null,
      outlineLoadByWeek: plan ? outlineWeekLoads(plan.startDate, input.planWeeks, lpm) : null,
      race: target ? { date: target.date, priority: target.priority ?? null } : null,
    })
    for (const p of projection.points) fitnessByDay.set(p.date, p)
  }

  /* hrv */
  const hrv = hrvStatusByDay(input.wellness, start, today)

  /* days */
  const days: SeasonDay[] = []
  for (let d = start, i = 0; d <= end && i < 5 * 366; d = isoAdd(d, 1), i++) {
    const lbs = loadByDay.get(d) ?? emptySports()
    const mbs = minByDay.get(d) ?? emptySports()
    for (const k of SEASON_SPORTS) {
      lbs[k] = Math.round(lbs[k])
      mbs[k] = Math.round(mbs[k])
    }
    const f = fitnessByDay.get(d)
    const h = hrv.get(d)
    const plannedMin = plannedMinByDay.get(d) ?? 0
    days.push({
      date: d,
      plannedMin,
      plannedLoad: Math.round(plannedMin * lpm),
      load: SEASON_SPORTS.reduce((s, k) => s + lbs[k], 0),
      loadBySport: lbs,
      actualMin: SEASON_SPORTS.reduce((s, k) => s + mbs[k], 0),
      minBySport: mbs,
      ctl: f ? f.ctl : null,
      atl: f ? f.atl : null,
      tsb: f ? f.tsb : null,
      projected: d > today,
      hrv: h?.hrv ?? null,
      hrvStatus: h?.status ?? null,
    })
  }

  const pastPlans = input.pastPlans ?? []
  const phases = [
    ...pastPlans.flatMap((p) => phaseBands(p.plan, p.weeks)),
    ...phaseBands(plan, input.planWeeks),
  ].sort((a, b) => a.start.localeCompare(b.start))
  const weeks = aggregateWeeks(days, plan, input.planWeeks, pastPlans)

  const nowPoint = fitnessByDay.get(today) ?? last
  const endPoint = fitnessByDay.get(target?.date ?? end)
  const selectedPoint = selected ? fitnessByDay.get(selected.date) : undefined

  return {
    today,
    start,
    end,
    plan: plan ? { id: plan.id, name: plan.name, startDate: plan.startDate, endDate: plan.endDate } : null,
    targetRace: target,
    selectedRace: selected,
    races: races.filter((r) => r.date >= start && r.date <= end),
    allRaces: races,
    phases: phases.filter((p) => p.end >= start && p.start <= end),
    days,
    weeks,
    planned,
    activities,
    markers,
    fitness: {
      ctlNow: nowPoint?.ctl ?? null,
      atlNow: nowPoint?.atl ?? null,
      tsbNow: nowPoint?.tsb ?? null,
      projectedEndCtl: endPoint?.ctl ?? null,
      projectionBasis: projection?.basis ?? null,
      projectionLabel: projection ? projectionBasisLabel(projection) : null,
      projectionPlanUntil: projection?.planUntil ?? null,
      selectedRaceCtl: selectedPoint?.ctl ?? null,
      selectedRaceTsb: selectedPoint?.tsb ?? null,
      loadPerMin: lpm,
    },
  }
}

/** Monday-based weekly aggregates of a dense day series. */
export function aggregateWeeks(
  days: SeasonDay[],
  plan: SeasonPlanInput | null,
  planWeeks: SeasonPlanWeekInput[],
  pastPlans: SeasonPastPlanInput[] = [],
): SeasonWeek[] {
  const byNumber = new Map(planWeeks.map((w) => [w.weekNumber, w]))
  const pastByNumber = pastPlans.map((p) => ({ ...p, byNumber: new Map(p.weeks.map((w) => [w.weekNumber, w])) }))
  const out: SeasonWeek[] = []
  let cur: SeasonWeek | null = null
  for (const d of days) {
    const ws = mondayOf(d.date)
    if (!cur || cur.weekStart !== ws) {
      let weekNumber: number | null = null
      let phase: SeasonPhase | null = null
      let targetMin: number | null = null
      if (plan) {
        // Plan weeks may not start on Monday — attribute by mid-week day.
        const n: number = Math.floor(daysBetween(plan.startDate, isoAdd(ws, 3)) / 7) + 1
        const w = byNumber.get(n)
        if (w) {
          weekNumber = n
          phase = asPhase(w.phase)
          targetMin = w.targetLoad
        }
      }
      if (weekNumber === null) {
        // Not in the active plan: look for the archived plan that covered this week.
        const mid = isoAdd(ws, 3)
        for (const p of pastByNumber) {
          if (mid < p.plan.startDate || mid > p.plan.endDate) continue
          const n = Math.floor(daysBetween(p.plan.startDate, mid) / 7) + 1
          const w = p.byNumber.get(n)
          if (!w) continue
          weekNumber = n
          phase = asPhase(w.phase)
          targetMin = w.targetLoad
          break
        }
      }
      cur = {
        weekStart: ws,
        weekNumber,
        phase,
        plannedMin: 0,
        plannedLoad: 0,
        targetMin,
        load: 0,
        loadBySport: emptySports(),
        actualMin: 0,
        minBySport: emptySports(),
        ctl: null,
        atl: null,
        tsb: null,
        projected: false,
        hrvLow: 0,
        hrvNormal: 0,
        hrvHigh: 0,
      }
      out.push(cur)
    }
    cur.plannedMin += d.plannedMin
    cur.plannedLoad += d.plannedLoad
    cur.load += d.load
    cur.actualMin += d.actualMin
    for (const k of SEASON_SPORTS) {
      cur.loadBySport[k] += d.loadBySport[k]
      cur.minBySport[k] += d.minBySport[k]
    }
    if (d.ctl !== null) {
      cur.ctl = d.ctl
      cur.atl = d.atl
      cur.tsb = d.tsb
      cur.projected = d.projected
    }
    if (d.hrvStatus === 'low') cur.hrvLow++
    else if (d.hrvStatus === 'normal') cur.hrvNormal++
    else if (d.hrvStatus === 'high') cur.hrvHigh++
  }
  for (const w of out) {
    if (w.ctl !== null) {
      w.ctl = round1(w.ctl)
      w.atl = w.atl !== null ? round1(w.atl) : null
      w.tsb = w.tsb !== null ? round1(w.tsb) : null
    }
  }
  return out
}
