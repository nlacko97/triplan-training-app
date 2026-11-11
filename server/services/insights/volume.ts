/**
 * Training-volume buckets for the Fitness → Training volume chart. Pure.
 *
 * Rules from the Nov 2026 data-understanding review:
 *   - Never add km across sports: `distance` is only valid for one sport, the
 *     default is time (or load) stacked by sport.
 *   - The bucket holding today is partial: it is flagged so the chart draws it
 *     as "so far" next to a ghost of the planned total, instead of a line that
 *     drops to 0 on a Monday.
 *   - A comparison period is clipped to the same elapsed days, so a partial
 *     week is never held against a full one.
 */

export const VOLUME_RANGES = ['week', 'month', '3m', '6m', 'ytd', 'year'] as const
export const VOLUME_SPORTS = ['all', 'swim', 'bike', 'run'] as const
export const VOLUME_COMPARES = ['none', 'prev', 'year1', 'year2'] as const
export const VOLUME_METRICS = ['time', 'load', 'distance'] as const
export const STACK_SPORTS = ['swim', 'bike', 'run', 'other'] as const

export type VolumeRange = (typeof VOLUME_RANGES)[number]
export type VolumeSport = (typeof VOLUME_SPORTS)[number]
export type VolumeCompare = (typeof VOLUME_COMPARES)[number]
export type VolumeMetric = (typeof VOLUME_METRICS)[number]
export type StackSport = (typeof STACK_SPORTS)[number]
export type BySport = Record<StackSport, number>

export type VolumePeriod = { start: string; bucketCount: number; granularity: 'daily' | 'weekly' }

export type VolumeActivity = {
  date: string
  sport: string
  durationSec: number | null
  distanceM: number | null
  trainingLoad: number | null
}

export type VolumeBucket = {
  start: string
  current: number
  compare: number | null
  bySport: BySport
  /** The bucket holding today: still filling up. */
  partial: boolean
  /** Planned total for a partial bucket (same unit), null when unknown. */
  planned: number | null
}

export type SportTotals = Record<'swim' | 'bike' | 'run', { hours: number; km: number; load: number }>

export type VolumeResult = {
  metric: VolumeMetric
  sport: VolumeSport
  range: VolumeRange
  compare: VolumeCompare
  granularity: 'daily' | 'weekly'
  unit: 'h' | 'km' | 'load'
  from: string
  to: string
  compareFrom: string | null
  compareTo: string | null
  buckets: VolumeBucket[]
  totals: { current: number; compare: number | null; deltaPct: number | null }
  compareLabel: string | null
  /** Per-sport totals over the range; km is only ever shown per sport. */
  sportTotals: SportTotals
}

const DAY = 86_400_000
const parse = (iso: string) => new Date(`${iso}T00:00:00Z`)
const isoOf = (d: Date) => d.toISOString().slice(0, 10)
export const addDaysIso = (iso: string, n: number) => isoOf(new Date(parse(iso).getTime() + n * DAY))
export function mondayOfIso(iso: string): string {
  const day = parse(iso).getUTCDay() || 7
  return addDaysIso(iso, -(day - 1))
}
const daysBetween = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / DAY)

export function currentPeriod(range: VolumeRange, todayIso: string): VolumePeriod {
  switch (range) {
    case 'week':
      return { start: addDaysIso(todayIso, -6), bucketCount: 7, granularity: 'daily' }
    case 'month':
      return { start: addDaysIso(todayIso, -29), bucketCount: 30, granularity: 'daily' }
    case '3m':
      return { start: addDaysIso(mondayOfIso(todayIso), -12 * 7), bucketCount: 13, granularity: 'weekly' }
    case '6m':
      return { start: addDaysIso(mondayOfIso(todayIso), -25 * 7), bucketCount: 26, granularity: 'weekly' }
    case 'ytd': {
      const start = mondayOfIso(`${todayIso.slice(0, 4)}-01-01`)
      return { start, bucketCount: Math.floor(daysBetween(start, mondayOfIso(todayIso)) / 7) + 1, granularity: 'weekly' }
    }
    case 'year':
      return { start: addDaysIso(mondayOfIso(todayIso), -51 * 7), bucketCount: 52, granularity: 'weekly' }
  }
}

export function compareShiftDays(compare: VolumeCompare, period: VolumePeriod): number | null {
  if (compare === 'none') return null
  const periodDays = period.granularity === 'daily' ? period.bucketCount : period.bucketCount * 7
  if (compare === 'prev') return periodDays
  return compare === 'year1' ? 364 : 728 // whole weeks keep Monday alignment
}

function bucketIndex(period: VolumePeriod, date: string): number {
  const delta = daysBetween(period.start, date)
  if (delta < 0) return -1
  const idx = period.granularity === 'daily' ? delta : Math.floor(delta / 7)
  return idx < period.bucketCount ? idx : -1
}

export function stackSport(sport: string): StackSport {
  return sport === 'swim' || sport === 'bike' || sport === 'run' ? sport : 'other'
}

/** One activity's value in the metric's unit. */
export function volumeValue(a: VolumeActivity, metric: VolumeMetric): number {
  if (metric === 'distance') return (a.distanceM ?? 0) / 1000
  if (metric === 'load') return a.trainingLoad ?? 0
  return (a.durationSec ?? 0) / 3600
}

/** `distance` summed over all sports is meaningless: fall back to time. */
export function effectiveMetric(metric: VolumeMetric, sport: VolumeSport): VolumeMetric {
  return metric === 'distance' && sport === 'all' ? 'time' : metric
}

export function buildVolume(args: {
  activities: VolumeActivity[]
  metric: VolumeMetric
  sport: VolumeSport
  range: VolumeRange
  compare: VolumeCompare
  todayIso: string
  /** Planned total (metric unit) of the bucket holding today. */
  plannedCurrent?: number | null
}): VolumeResult {
  const { sport, range, compare, todayIso } = args
  const metric = effectiveMetric(args.metric, sport)
  const period = currentPeriod(range, todayIso)
  const shift = compareShiftDays(compare, period)
  const comparePeriod = shift === null ? null : { ...period, start: addDaysIso(period.start, -shift) }
  const compareTo = shift === null ? null : addDaysIso(todayIso, -shift)

  const want = (s: string) => sport === 'all' || s === sport
  const empty = (): BySport => ({ swim: 0, bike: 0, run: 0, other: 0 })
  const current = Array.from({ length: period.bucketCount }, () => 0)
  const bySport = Array.from({ length: period.bucketCount }, empty)
  const previous = comparePeriod ? Array.from({ length: comparePeriod.bucketCount }, () => 0) : null
  const sportTotals: SportTotals = {
    swim: { hours: 0, km: 0, load: 0 },
    bike: { hours: 0, km: 0, load: 0 },
    run: { hours: 0, km: 0, load: 0 },
  }

  for (const a of args.activities) {
    if (!a.date || a.date > todayIso) continue
    const ci = bucketIndex(period, a.date)
    if (ci >= 0) {
      const s = stackSport(a.sport)
      if (s !== 'other') {
        sportTotals[s].hours += (a.durationSec ?? 0) / 3600
        sportTotals[s].km += (a.distanceM ?? 0) / 1000
        sportTotals[s].load += a.trainingLoad ?? 0
      }
    }
    if (!want(a.sport)) continue
    const v = volumeValue(a, metric)
    if (!(v > 0)) continue
    if (ci >= 0) {
      current[ci]! += v
      bySport[ci]![stackSport(a.sport)] += v
    }
    if (comparePeriod && previous && compareTo && a.date <= compareTo) {
      const pi = bucketIndex(comparePeriod, a.date)
      if (pi >= 0) previous[pi]! += v
    }
  }

  const r2 = (n: number) => Math.round(n * 100) / 100
  const todayIdx = bucketIndex(period, todayIso)
  const buckets: VolumeBucket[] = current.map((cur, i) => {
    const partial = i === todayIdx
    const bs = bySport[i]!
    return {
      start: addDaysIso(period.start, period.granularity === 'daily' ? i : i * 7),
      current: r2(cur),
      compare: previous ? r2(previous[i] ?? 0) : null,
      bySport: { swim: r2(bs.swim), bike: r2(bs.bike), run: r2(bs.run), other: r2(bs.other) },
      partial,
      planned: partial && args.plannedCurrent != null ? r2(args.plannedCurrent) : null,
    }
  })

  const sum = (arr: number[]) => arr.reduce((s, n) => s + n, 0)
  const currentTotal = r2(sum(current))
  const compareTotal = previous ? r2(sum(previous)) : null
  const deltaPct = compareTotal && compareTotal > 0 ? Math.round(((currentTotal - compareTotal) / compareTotal) * 100) : null
  for (const k of ['swim', 'bike', 'run'] as const) {
    sportTotals[k] = { hours: r2(sportTotals[k].hours), km: Math.round(sportTotals[k].km * 10) / 10, load: Math.round(sportTotals[k].load) }
  }

  return {
    metric,
    sport,
    range,
    compare,
    granularity: period.granularity,
    unit: metric === 'distance' ? 'km' : metric === 'load' ? 'load' : 'h',
    from: period.start,
    to: todayIso,
    compareFrom: comparePeriod?.start ?? null,
    compareTo,
    buckets,
    totals: { current: currentTotal, compare: compareTotal, deltaPct },
    compareLabel: compare === 'none' ? null : compare === 'prev' ? 'Previous period' : compare === 'year1' ? '1 year ago' : '2 years ago',
    sportTotals,
  }
}

/** Planned total for [from, to] in the metric's unit; null for distance (plans rarely carry it). */
export function plannedVolume(
  sessions: Array<{ scheduledDate: string; type: string; durationMin: number | null }>,
  opts: { from: string; to: string; metric: VolumeMetric; sport: VolumeSport; loadPerMin: number },
): number | null {
  if (opts.metric === 'distance') return null
  let min = 0
  let any = false
  for (const s of sessions) {
    if (s.scheduledDate < opts.from || s.scheduledDate > opts.to || s.type === 'rest' || !s.durationMin) continue
    if (opts.sport !== 'all' && s.type !== opts.sport) continue
    min += s.durationMin
    any = true
  }
  if (!any) return null
  return opts.metric === 'load' ? min * opts.loadPerMin : min / 60
}
