import { and, asc, eq, isNull, sql } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import type { ThresholdValues } from '../../db/schema/athlete'
import type { LoadSport, LoadThresholds } from '~~/shared/load'

/**
 * Thresholds in force on a given date, for the load engine.
 *
 * Resolution per field, latest first:
 *   1. athlete_threshold_history rows with effective_date ≤ date (carried forward)
 *   2. the earliest history row (for activities before any history exists)
 *   3. current athlete_metrics / profile
 * Resting HR is a daily value: that day's Garmin (or intervals) wellness RHR,
 * falling back to the nearest earlier day, then the timeline.
 */

export type ThresholdTimeline = {
  rows: Array<{ date: string; values: ThresholdValues }>
  current: ThresholdValues
  sex: 'male' | 'female' | null
  /** date → resting HR from daily wellness. */
  restingHrByDate: Map<string, number>
}

type LthrKey = 'run' | 'bike' | 'swim'

function pick<K extends keyof ThresholdValues>(tl: ThresholdTimeline, date: string, key: K): ThresholdValues[K] | undefined {
  let found: ThresholdValues[K] | undefined
  for (const r of tl.rows) {
    if (r.date > date) break
    const v = r.values[key]
    if (v !== undefined && v !== null) found = v
  }
  if (found !== undefined) return found
  for (const r of tl.rows) {
    const v = r.values[key]
    if (v !== undefined && v !== null) return v
  }
  return tl.current[key] ?? undefined
}

function lthrFor(tl: ThresholdTimeline, date: string, sport: LoadSport): number | null {
  const key: LthrKey | null = sport === 'run' || sport === 'bike' || sport === 'swim' ? sport : null
  let found: number | null = null
  const consider = (l: ThresholdValues['lthr']) => {
    if (!l) return
    const v = (key ? l[key] : null) ?? l.default ?? null
    if (typeof v === 'number') found = v
  }
  for (const r of tl.rows) {
    if (r.date > date) break
    consider(r.values.lthr)
  }
  if (found === null) for (const r of tl.rows) if (found === null) consider(r.values.lthr)
  if (found === null) consider(tl.current.lthr)
  return found
}

function restingHrFor(tl: ThresholdTimeline, date: string): number | null {
  const exact = tl.restingHrByDate.get(date)
  if (exact !== undefined) return exact
  // Nearest earlier day within two weeks (watch not worn last night).
  const d = new Date(`${date}T00:00:00Z`)
  for (let i = 1; i <= 14; i++) {
    d.setUTCDate(d.getUTCDate() - 1)
    const v = tl.restingHrByDate.get(d.toISOString().slice(0, 10))
    if (v !== undefined) return v
  }
  return (pick(tl, date, 'restingHr') as number | null | undefined) ?? null
}

export function thresholdsAt(tl: ThresholdTimeline, date: string, sport: LoadSport): LoadThresholds {
  return {
    ftpWatts: pick(tl, date, 'ftpWatts') ?? null,
    runThresholdSecPerKm: pick(tl, date, 'runThresholdSecPerKm') ?? null,
    swimCssSecPer100m: pick(tl, date, 'swimCssSecPer100m') ?? null,
    lthr: lthrFor(tl, date, sport),
    restingHr: restingHrFor(tl, date),
    maxHr: pick(tl, date, 'maxHr') ?? null,
    sex: tl.sex,
  }
}

const n = (v: unknown): number | null => {
  const x = typeof v === 'string' ? Number(v) : v
  return typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : null
}

/** LTHR from the app's HR zones: the top of Z4 is threshold (zones are % of LTHR). */
function lthrFromZones(zones: unknown): number | null {
  if (!Array.isArray(zones)) return null
  const z4 = zones[3] as { high?: unknown } | undefined
  return n(z4?.high)
}

export async function loadThresholdTimeline(userId: string): Promise<ThresholdTimeline> {
  const db = useDb()
  const [history, metricsRow, profileRow, garminCfg] = await Promise.all([
    db
      .select()
      .from(schema.athleteThresholdHistory)
      .where(eq(schema.athleteThresholdHistory.userId, userId))
      .orderBy(asc(schema.athleteThresholdHistory.effectiveDate), asc(schema.athleteThresholdHistory.id)),
    db.select().from(schema.athleteMetrics).where(eq(schema.athleteMetrics.userId, userId)).limit(1),
    db.select().from(schema.athleteProfiles).where(eq(schema.athleteProfiles.userId, userId)).limit(1),
    db.select().from(schema.garminConfig).where(eq(schema.garminConfig.userId, userId)).limit(1),
  ])
  const m = metricsRow[0]?.payload ?? {}
  const p = profileRow[0]?.payload ?? {}
  const gz = (garminCfg[0]?.hrZones ?? []) as Record<string, unknown>[]
  const gDefault = gz.find((z) => z.sport === 'DEFAULT') ?? gz[0]
  const gLthr = (sport: string) => n((gz.find((z) => z.sport === sport) ?? gDefault)?.lactateThresholdHeartRateUsed)

  const current: ThresholdValues = {
    ftpWatts: n(m.ftpWatts),
    runThresholdSecPerKm: n(m.thresholdPacePerKmSeconds),
    swimCssSecPer100m: n(m.cssSecondsPer100m),
    maxHr: n(m.maxHr) ?? n(p.maxHr) ?? n(gDefault?.maxHeartRateUsed),
    restingHr: n(gDefault?.restingHeartRateUsed),
    lthr: {
      default: lthrFromZones(m.hrZones) ?? gLthr('DEFAULT'),
      run: gLthr('RUNNING'),
      bike: gLthr('CYCLING'),
      swim: gLthr('SWIMMING'),
    },
  }

  // Daily resting HR: Garmin first, intervals wellness for days Garmin lacks.
  const restingHrByDate = new Map<string, number>()
  const iw = await db
    .select({ date: schema.intervalsIcuWellness.entryDate, rhr: sql<string | null>`${schema.intervalsIcuWellness.payload}->>'restingHr'` })
    .from(schema.intervalsIcuWellness)
    .where(eq(schema.intervalsIcuWellness.userId, userId))
  for (const r of iw) if (n(r.rhr)) restingHrByDate.set(String(r.date), n(r.rhr)!)
  const gd = await db
    .select({ date: schema.garminDaily.entryDate, rhr: sql<string | null>`${schema.garminDaily.payload}->>'restingHr'` })
    .from(schema.garminDaily)
    .where(eq(schema.garminDaily.userId, userId))
  for (const r of gd) if (n(r.rhr)) restingHrByDate.set(String(r.date), n(r.rhr)!)

  const sex = p.gender === 'female' ? 'female' : p.gender === 'male' ? 'male' : null
  return {
    rows: history.map((h) => ({ date: String(h.effectiveDate), values: h.payload })),
    current,
    sex,
    restingHrByDate,
  }
}

/**
 * Seed athlete_threshold_history from the thresholds intervals.icu stamped on
 * each activity (icu_ftp, lthr, threshold_pace, athlete_max_hr). One row per
 * date on which any value changed. Idempotent (replaces source='intervals').
 */
export async function seedThresholdsFromIntervals(userId: string): Promise<number> {
  const db = useDb()
  const rows = await db
    .select({ date: schema.intervalsIcuWorkouts.workoutDate, raw: schema.intervalsIcuWorkouts.raw })
    .from(schema.intervalsIcuWorkouts)
    .where(and(eq(schema.intervalsIcuWorkouts.userId, userId), isNull(schema.intervalsIcuWorkouts.deletedAt)))
    .orderBy(asc(schema.intervalsIcuWorkouts.workoutDate))

  const state: ThresholdValues & { lthr: NonNullable<ThresholdValues['lthr']> } = { lthr: {} }
  const changes = new Map<string, ThresholdValues>()
  const note = (date: string, patch: ThresholdValues) => {
    const cur = changes.get(date) ?? {}
    changes.set(date, { ...cur, ...patch, lthr: { ...(cur.lthr ?? {}), ...(patch.lthr ?? {}) } })
  }
  for (const r of rows) {
    const raw = (r.raw ?? {}) as Record<string, unknown>
    const date = r.date ? String(r.date) : null
    if (!date) continue
    const type = String(raw.type ?? '')
    const fam: LthrKey | 'default' = /Run/.test(type) ? 'run' : /Ride/.test(type) ? 'bike' : /Swim/.test(type) ? 'swim' : 'default'
    const ftp = fam === 'bike' ? n(raw.icu_ftp) : null
    if (ftp && ftp !== state.ftpWatts) {
      state.ftpWatts = ftp
      note(date, { ftpWatts: ftp })
    }
    const tp = n(raw.threshold_pace) // m/s
    if (tp && fam === 'run') {
      const secKm = Math.round(1000 / tp)
      if (secKm !== state.runThresholdSecPerKm) {
        state.runThresholdSecPerKm = secKm
        note(date, { runThresholdSecPerKm: secKm })
      }
    }
    if (tp && fam === 'swim') {
      const sec100 = Math.round(100 / tp)
      if (sec100 !== state.swimCssSecPer100m) {
        state.swimCssSecPer100m = sec100
        note(date, { swimCssSecPer100m: sec100 })
      }
    }
    const lthr = n(raw.lthr)
    if (lthr && state.lthr[fam] !== lthr) {
      state.lthr[fam] = lthr
      note(date, { lthr: { [fam]: lthr } })
    }
    const maxHr = n(raw.athlete_max_hr)
    if (maxHr && maxHr !== state.maxHr) {
      state.maxHr = maxHr
      note(date, { maxHr })
    }
  }
  await db
    .delete(schema.athleteThresholdHistory)
    .where(and(eq(schema.athleteThresholdHistory.userId, userId), eq(schema.athleteThresholdHistory.source, 'intervals')))
  const values = [...changes.entries()].map(([date, payload]) => ({ userId, effectiveDate: date, payload, source: 'intervals' }))
  if (values.length) await db.insert(schema.athleteThresholdHistory).values(values)
  return values.length
}

/**
 * Record a Settings → Metrics edit as a threshold change effective `date`, and
 * mark Garmin activities from that date on for a load recompute. Earlier
 * activities keep the loads computed with the thresholds of their time.
 */
export async function recordThresholdChange(userId: string, date: string, values: ThresholdValues): Promise<void> {
  const db = useDb()
  const H = schema.athleteThresholdHistory
  await db
    .insert(H)
    .values({ userId, effectiveDate: date, payload: values, source: 'metrics' })
    .onConflictDoUpdate({ target: [H.userId, H.effectiveDate, H.source], set: { payload: values, createdAt: new Date() } })
  await db
    .update(schema.garminActivities)
    .set({ computed: null })
    .where(and(eq(schema.garminActivities.userId, userId), sql`${schema.garminActivities.activityDate} >= ${date}`))
}
