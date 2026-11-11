import { FORM_ZONE_MEANING, FORM_ZONE_TONE, formZone } from '../formZones'

/**
 * "In your data" payloads (owner-only, /api/learn/data/:widget) and the pure
 * readings the components turn into one sentence. The rules here mirror what
 * the articles say, so a change to an article's advice belongs here too.
 */

export type ApiLearnFitness = {
  today: string
  points: Array<{ date: string; ctl: number; atl: number; tsb: number; projected: boolean }>
}

export const LEARN_WELLNESS_METRICS = ['hrv', 'resting-hr', 'sleep', 'vo2max'] as const
export type LearnWellnessMetric = (typeof LEARN_WELLNESS_METRICS)[number]

/** One wellness metric over 60 days. Sleep values are hours; VO2max ml/kg/min (no band). */
export type ApiLearnWellness = {
  today: string
  metric: LearnWellnessMetric
  days: Array<{ date: string; value: number | null; mean7: number | null; low: number | null; high: number | null; score: number | null }>
  latest: {
    date: string | null
    value: number | null
    mean7: number | null
    low: number | null
    high: number | null
    baselineMean: number | null
    status: 'below' | 'normal' | 'above' | 'unknown'
    baselinePoints: number
    daysStale: number
    /** Sleep: nights under 7 h in the last 7. */
    shortNights: number | null
    score: number | null
  } | null
}

export type ApiLearnReadiness = { today: string; detail: import('../readiness').ReadinessDetail | null }

export type ApiLearnThresholds = {
  today: string
  current: {
    ftpWatts: number | null
    runThresholdSecPerKm: number | null
    swimCssSecPer100m: number | null
    lthrRun: number | null
    lthrBike: number | null
    maxHr: number | null
  }
  lastChange: Partial<Record<keyof ApiLearnThresholds['current'], { date: string; from: number; to: number }>>
}

export const LEARN_SESSION_KINDS = ['load', 'power', 'durability', 'run-form', 'swim', 'zones', 'elevation', 'moving', 'rpe', 'training-effect'] as const
export type LearnSessionsKind = (typeof LEARN_SESSION_KINDS)[number]

export type ApiLearnSessions = {
  today: string
  kind: LearnSessionsKind
  sessions: Array<{
    externalId: string
    date: string
    sport: string
    title: string
    movingSec: number
    load: number | null
    intensity: number | null
    np: number | null
    avgPower: number | null
    decoupling: number | null
    ef: number | null
    distanceM: number | null
    elapsedSec: number | null
    gctMs: number | null
    voMm: number | null
    cadence: number | null
    runPowerW: number | null
    gapSecPerKm: number | null
    swolf: number | null
    strokesPerLength: number | null
    polarizationIndex: number | null
    elevationM: number | null
    elevationIntervalsM: number | null
    elevationSource: string | null
    rpe: number | null
    sessionRpe: number | null
    teAerobic: number | null
    teAnaerobic: number | null
  }>
}

export const LEARN_RECORD_CATEGORIES = ['bike', 'run', 'swim'] as const
export type LearnRecordCategory = (typeof LEARN_RECORD_CATEGORIES)[number]

export type ApiLearnRecords = {
  category: LearnRecordCategory
  records: Array<{ id: string; label: string; unit: string; better: 'higher' | 'lower'; distanceM: number | null; allTime: { value: number; date: string | null; activityId: string | null } | null; season: { value: number; date: string | null } | null }>
}

export type ApiLearnLongSessions = {
  today: string
  sessions: Array<{
    externalId: string
    date: string
    sport: string
    title: string
    movingSec: number
    load: number | null
    intensity: number | null
    carbsUsedG: number | null
  }>
}

export const LEARN_WIDGETS = ['fitness', 'wellness', 'long-sessions', 'thresholds', 'sessions', 'readiness', 'records'] as const
export type LearnWidget = (typeof LEARN_WIDGETS)[number]

/** TSB reading for Learn: the shared form zones (shared/formZones.ts), the same words as the Fitness page. */
export function formReading(tsb: number): { label: string; tone: 'positive' | 'ink' | 'warn' | 'danger' | 'mute' } {
  const z = formZone(tsb)
  return { label: FORM_ZONE_MEANING[z], tone: FORM_ZONE_TONE[z] }
}

/**
 * Carbohydrate guideline for a session's duration, from the 2016 ACSM/AND/DC
 * position stand table (Thomas et al.): < 45 min none needed, 45–75 min small
 * amounts or a mouth rinse, 1–2.5 h 30–60 g/h, > 2.5–3 h up to 90 g/h.
 */
export function carbGuideline(movingSec: number): { low: number; high: number; text: string } {
  const min = movingSec / 60
  if (min < 45) return { low: 0, high: 0, text: 'not needed' }
  if (min < 75) return { low: 0, high: 30, text: 'small amounts or a mouth rinse' }
  if (min <= 150) return { low: 30, high: 60, text: '30–60 g/h' }
  return { low: 30, high: 90, text: 'up to 90 g/h, from a glucose + fructose mix' }
}
