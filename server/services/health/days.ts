/**
 * Pure builders that turn raw wellness rows + activities into the dense,
 * per-calendar-day records the Health page and the insight engine consume.
 */
import { computeReadinessDetail, READINESS_HISTORY_DAYS, READINESS_NORMAL_BAND_SD } from '../../../shared/readiness'
import type { DayRef, DaySession, HealthDay, HealthSport, MetricStatus } from '../../../shared/health'
import { isNum, mean, sd } from './stats'

/** The subset of the normalized Wellness payload we read. */
export type WellnessLike = {
  date: string
  hrvRmssd?: number | null
  restingHr?: number | null
  sleepDurationSec?: number | null
  sleepScore?: number | null
  sleepQuality?: number | null
  weightKg?: number | null
  vo2max?: number | null
  stress?: number | null
  bodyBattery?: number | null
  spo2?: number | null
  respiration?: number | null
  steps?: number | null
  mood?: number | null
  motivation?: number | null
  soreness?: number | null
  fatigue?: number | null
  notes?: string | null
  ctl?: number | null
  atl?: number | null
}

export type ActivityLike = {
  externalId: string
  date: string
  sport: string
  title?: string | null
  durationSec?: number | null
  trainingLoad?: number | null
}

const MS_DAY = 86_400_000
const dayNum = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / MS_DAY)
export const isoFromDayNum = (n: number) => new Date(n * MS_DAY).toISOString().slice(0, 10)

const SPORTS = new Set(['swim', 'bike', 'run', 'strength', 'ski', 'basketball', 'climbing', 'other'])

/** SD floors as a fraction of the baseline mean (mirrors the readiness model). */
const SD_FLOOR: Record<string, number> = { hrv: 0.04, rhr: 0.02, sleepSec: 0.04, sleepScore: 0.04 }

const val = (v: unknown): number | null => (isNum(v) ? v : null)

export type DenseDay = {
  date: string
  w: WellnessLike | null
  load: number
  sessions: DaySession[]
}

/** One entry per calendar day from the first wellness record through `today`. */
export function buildDense(wellness: WellnessLike[], activities: ActivityLike[], today: string): DenseDay[] {
  if (wellness.length === 0) return []
  const byDate = new Map(wellness.map((w) => [w.date, w]))
  const sessionsByDate = new Map<string, DaySession[]>()
  for (const a of activities) {
    if (!a.date || !a.externalId) continue
    const list = sessionsByDate.get(a.date) ?? []
    list.push({
      externalId: a.externalId,
      sport: (SPORTS.has(a.sport) ? a.sport : 'other') as HealthSport,
      title: a.title ?? '',
      durationSec: val(a.durationSec),
      load: val(a.trainingLoad),
    })
    sessionsByDate.set(a.date, list)
  }
  const first = wellness.reduce((m, w) => (w.date < m ? w.date : m), wellness[0]!.date)
  const last = wellness.reduce((m, w) => (w.date > m ? w.date : m), wellness[0]!.date)
  const end = dayNum(today) > dayNum(last) ? today : last
  const out: DenseDay[] = []
  for (let n = dayNum(first); n <= dayNum(end); n++) {
    const date = isoFromDayNum(n)
    const sessions = sessionsByDate.get(date) ?? []
    out.push({
      date,
      w: byDate.get(date) ?? null,
      load: sessions.reduce((s, x) => s + (x.load ?? 0), 0),
      sessions,
    })
  }
  return out
}

type Metric = 'hrv' | 'rhr' | 'sleepSec' | 'sleepScore'

export function metricOf(w: WellnessLike | null, m: Metric): number | null {
  if (!w) return null
  switch (m) {
    case 'hrv': return val(w.hrvRmssd)
    case 'rhr': return val(w.restingHr)
    case 'sleepSec': return val(w.sleepDurationSec)
    case 'sleepScore': return val(w.sleepScore)
  }
}

function refFor(dense: DenseDay[], i: number, m: Metric): DayRef {
  const v = metricOf(dense[i]!.w, m)
  const trail7 = []
  for (let k = Math.max(0, i - 6); k <= i; k++) {
    const x = metricOf(dense[k]!.w, m)
    if (x !== null) trail7.push(x)
  }
  const base: number[] = []
  for (let k = Math.max(0, i - 60); k < i; k++) {
    const x = metricOf(dense[k]!.w, m)
    if (x !== null) base.push(x)
  }
  const mean7 = mean(trail7)
  const base60 = base.length >= 7 ? mean(base) : null
  let sd60: number | null = null
  if (base60 !== null) sd60 = Math.max(sd(base) ?? 0, base60 * SD_FLOOR[m]!)
  const z = v !== null && base60 !== null && sd60 ? (v - base60) / sd60 : null
  let status: MetricStatus = 'unknown'
  if (z !== null) status = z > READINESS_NORMAL_BAND_SD ? 'above' : z < -READINESS_NORMAL_BAND_SD ? 'below' : 'normal'
  return {
    mean7,
    base60,
    sd60,
    z,
    deltaPct: v !== null && base60 ? ((v - base60) / base60) * 100 : null,
    status,
  }
}

/** Dense days → display records (oldest first). Readiness is the shared model per day. */
export function buildDayRecords(dense: DenseDay[]): HealthDay[] {
  // Entries that exist, for the readiness model (needs <= 67 preceding entries).
  const entries = dense.filter((d) => d.w !== null).map((d) => d.w!)
  const entryIdx = new Map(entries.map((e, i) => [e.date, i]))
  const readinessOf = (date: string, w: WellnessLike): number | null => {
    const hasSignal =
      isNum(w.hrvRmssd) || isNum(w.restingHr) || isNum(w.sleepScore) || isNum(w.sleepDurationSec)
    if (!hasSignal) return null
    const k = entryIdx.get(date)!
    const slice = entries.slice(Math.max(0, k - READINESS_HISTORY_DAYS), k + 1)
    return computeReadinessDetail(
      slice.map((e) => ({
        date: e.date,
        hrvRmssd: val(e.hrvRmssd),
        restingHr: val(e.restingHr),
        sleepScore: val(e.sleepScore),
        sleepDurationSec: val(e.sleepDurationSec),
      })),
      { today: date },
    ).score
  }

  return dense.map((d, i) => {
    const w = d.w
    const hrv = metricOf(w, 'hrv')
    const rhr = metricOf(w, 'rhr')
    const sleepSec = metricOf(w, 'sleepSec')
    const sleepScore = metricOf(w, 'sleepScore')
    return {
      date: d.date,
      hrv,
      rhr,
      sleepSec,
      sleepScore,
      sleepQuality: val(w?.sleepQuality),
      weightKg: val(w?.weightKg),
      vo2max: val(w?.vo2max),
      stress: val(w?.stress),
      bodyBattery: val(w?.bodyBattery),
      spo2: val(w?.spo2),
      respiration: val(w?.respiration),
      steps: val(w?.steps),
      mood: val(w?.mood),
      motivation: val(w?.motivation),
      soreness: val(w?.soreness),
      fatigue: val(w?.fatigue),
      notes: w?.notes && w.notes.trim() ? w.notes : null,
      ctl: val(w?.ctl),
      atl: val(w?.atl),
      load: Math.round(d.load),
      sessions: d.sessions,
      readiness: w ? readinessOf(d.date, w) : null,
      refs: {
        hrv: refFor(dense, i, 'hrv'),
        rhr: refFor(dense, i, 'rhr'),
        sleepSec: refFor(dense, i, 'sleepSec'),
        sleepScore: refFor(dense, i, 'sleepScore'),
      },
      empty: hrv === null && rhr === null && sleepSec === null && sleepScore === null,
    }
  })
}

/** Which optional metrics the athlete has ever recorded. */
export function availability(days: HealthDay[]): Record<string, boolean> {
  const keys = [
    'hrv', 'rhr', 'sleepSec', 'sleepScore', 'sleepQuality', 'weightKg', 'vo2max', 'stress',
    'bodyBattery', 'spo2', 'respiration', 'steps', 'mood', 'motivation', 'soreness', 'fatigue', 'notes', 'ctl',
  ] as const
  const out: Record<string, boolean> = {}
  for (const k of keys) out[k] = days.some((d) => d[k] !== null)
  out.load = days.some((d) => d.load > 0)
  return out
}
