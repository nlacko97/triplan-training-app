/**
 * Session postcards: a shareable image of one of MY OWN sessions, drawn on a
 * fixed canvas (1080 wide) and exported to PNG on the device. Pure helpers
 * here (tested in tests/unit/postcard.test.ts); the card is Card.vue.
 *
 * Privacy: the route is the coordinate-free shape from the owner-only
 * endpoint (shared/routeShape.ts), never a map. Nothing leaves the device
 * until the athlete shares the PNG themselves.
 */
import type { ActivityDetail, ActivityExtras, ReplayLap } from '~~/server/services/replay/types'
import { fmtClock, fmtPace } from '~~/server/services/replay/analysis'

export type PostcardFormat = 'story' | 'portrait'
/** `clear` has no background at all: a transparent PNG to lay over a photo. */
export type PostcardStyle = 'sport' | 'paper' | 'ink' | 'clear'
/** Text colour on the clear look: light for darker photos, dark for bright ones. */
export type ClearInk = 'light' | 'dark'

/** How many numbers a card can carry. */
export const MAX_STATS = 6

export const POSTCARD_SIZE: Record<PostcardFormat, { w: number; h: number; label: string }> = {
  story: { w: 1080, h: 1920, label: 'Story · 1080 × 1920' },
  portrait: { w: 1080, h: 1350, label: 'Post · 1080 × 1350' },
}

export type PostcardStat = {
  key: string
  label: string
  /** Used when three numbers share a row. */
  short: string
  value: string
  unit?: string
}

const km = (m: number) => (m >= 10000 ? (m / 1000).toFixed(1) : (m / 1000).toFixed(2))

/**
 * Every number worth putting on a card for this sport, most telling first.
 * The first two are the default pick.
 */
export function postcardStats(a: ActivityDetail, x: Pick<ActivityExtras, 'thresholdSpeed'> | null, cadenceScale = 1): PostcardStat[] {
  const moving = a.movingTimeSec ?? a.durationSec ?? null
  const speed = a.distanceM && moving ? a.distanceM / moving : null
  const out: PostcardStat[] = []
  const push = (s: PostcardStat | null | false | undefined | 0) => {
    if (s) out.push(s)
  }
  const n = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0
  const st = (key: string, label: string, short: string, value: string, unit?: string): PostcardStat => ({ key, label, short, value, unit })

  const dist = n(a.distanceM) && a.distanceM > 100 && st('dist', 'Distance', 'Dist', a.sport === 'swim' ? Math.round(a.distanceM).toLocaleString('en-US') : km(a.distanceM), a.sport === 'swim' ? 'm' : 'km')
  const time = n(moving) && st('time', a.sport === 'strength' ? 'Duration' : 'Moving time', 'Time', fmtClock(moving))
  const elapsed = n(a.elapsedTimeSec) && n(moving) && a.elapsedTimeSec - moving >= 120 && st('elapsed', 'Elapsed time', 'Elapsed', fmtClock(a.elapsedTimeSec))
  const elev = n(a.elevationGainM) && a.elevationGainM >= 20 && a.sport !== 'swim' && st('elev', 'Climbing', 'Climb', `${Math.round(a.elevationGainM)}`, 'm')
  const load = n(a.trainingLoad) && st('load', 'Load', 'Load', `${Math.round(a.trainingLoad)}`, 'TSS')
  const hr = n(a.avgHr) && st('hr', 'Avg heart rate', 'Avg HR', `${Math.round(a.avgHr)}`, 'bpm')
  const maxHr = n(a.maxHr) && st('maxhr', 'Max heart rate', 'Max HR', `${Math.round(a.maxHr)}`, 'bpm')
  const kcal = n(a.calories) && st('kcal', 'Calories', 'kcal', Math.round(a.calories).toLocaleString('en-US'), 'kcal')
  const temp = typeof a.avgTempC === 'number' && Number.isFinite(a.avgTempC) && st('temp', 'Temperature', 'Temp', `${Math.round(a.avgTempC)}`.replace('-', '−'), '°C')
  const rpe = n(a.perceivedExertion) && st('rpe', 'Effort', 'Effort', `${Math.round(a.perceivedExertion)}`, '/10')
  const te = n(a.trainingEffectAerobic) && st('te', 'Aerobic effect', 'Aerobic', a.trainingEffectAerobic.toFixed(1), '/5')

  if (a.sport === 'bike') {
    push(dist)
    push(n(a.weightedAvgPower) ? st('np', 'Normalized power', 'NP', `${Math.round(a.weightedAvgPower)}`, 'W') : n(a.avgPower) && st('ap', 'Avg power', 'Power', `${Math.round(a.avgPower)}`, 'W'))
    push(time)
    push(elev)
    push(speed && st('speed', 'Avg speed', 'Speed', (speed * 3.6).toFixed(1), 'km/h'))
    push(n(a.weightedAvgPower) && n(a.avgPower) && st('ap', 'Avg power', 'Power', `${Math.round(a.avgPower)}`, 'W'))
    push(n(a.intensity) && st('if', 'Intensity factor', 'IF', a.intensity.toFixed(2)))
    push(n(a.avgPower) && n(moving) && st('kj', 'Work', 'Work', Math.round((a.avgPower * moving) / 1000).toLocaleString('en-US'), 'kJ'))
    push(load)
    push(hr)
    push(maxHr)
    push(n(a.avgCadence) && st('rpm', 'Cadence', 'Cadence', `${Math.round(a.avgCadence)}`, 'rpm'))
  } else if (a.sport === 'run') {
    push(dist)
    push(speed && st('pace', 'Pace', 'Pace', fmtPace(speed, 'run'), '/km'))
    push(time)
    push(elev)
    push(n(a.gradeAdjustedPaceSecondsPerKm) && st('gap', 'Grade-adjusted pace', 'GAP', fmtPace(1000 / a.gradeAdjustedPaceSecondsPerKm, 'run'), '/km'))
    push(n(a.avgCadence) && st('cad', 'Cadence', 'Cadence', `${Math.round(a.avgCadence * cadenceScale)}`, 'spm'))
    push(n(a.runPowerW) && st('rpw', 'Run power', 'Power', `${Math.round(a.runPowerW)}`, 'W'))
    push(n(a.stepLengthM) && st('step', 'Step length', 'Step', a.stepLengthM.toFixed(2), 'm'))
    push(load)
    push(hr)
    push(maxHr)
  } else if (a.sport === 'swim') {
    push(dist)
    push(speed && st('pace', 'Pace', 'Pace', fmtPace(speed, 'swim'), '/100m'))
    push(time)
    push(x?.thresholdSpeed && speed && st('css', 'vs CSS', 'vs CSS', cssDelta(speed, x.thresholdSpeed), '/100m'))
    push(n(a.swolf) && st('swolf', 'SWOLF', 'SWOLF', `${Math.round(a.swolf)}`))
    push(n(a.swimStrokesPerLength) && st('spl', 'Strokes per length', 'Strokes', a.swimStrokesPerLength.toFixed(1)))
    push(n(a.avgCadence) && st('spm', 'Stroke rate', 'Rate', `${Math.round(a.avgCadence)}`, 'spm'))
    push(load)
  } else {
    push(time)
    push(dist)
    push(load)
    push(elev)
    push(hr)
    push(maxHr)
  }
  push(elapsed)
  push(te)
  push(rpe)
  push(kcal)
  push(temp)
  // Duplicates can happen when a fallback and an extra coincide (avg power).
  return out.filter((s, i) => out.findIndex((o) => o.key === s.key) === i)
}

/** "−4 s" faster than CSS per 100 m, "+6 s" slower. */
function cssDelta(speed: number, css: number): string {
  const d = Math.round(100 / speed - 100 / css)
  return d === 0 ? '±0 s' : `${d < 0 ? '−' : '+'}${Math.abs(d)} s`
}

/** Default pick: the first two numbers for the sport. */
export function defaultStatKeys(stats: PostcardStat[]): string[] {
  return stats.slice(0, 2).map((s) => s.key)
}

/** Toggle `key` in a pick of at most `max`, dropping the oldest when one more comes in. */
export function toggleStat(picked: string[], key: string, max = MAX_STATS): string[] {
  if (picked.includes(key)) return picked.filter((k) => k !== key)
  return [...picked, key].slice(-max)
}

/** Columns for n numbers: 1, 2, 3, then 2×2, then rows of three. */
export function statColumns(n: number): number {
  return n <= 3 ? Math.max(1, n) : n === 4 ? 2 : 3
}

/** Largest number size before fitting, by format, columns and rows. */
export function statMaxPx(format: PostcardFormat, n: number): number {
  const cols = statColumns(n)
  const rows = Math.ceil(n / cols)
  const story = format === 'story'
  const base = cols === 1 ? (story ? 190 : 150) : cols === 2 ? (story ? 150 : 118) : story ? 104 : 84
  return rows > 1 ? Math.round(base * (story ? 0.86 : 0.74)) : base
}

/**
 * Largest whole size in [min, max] for which `fits(size)` holds, by binary
 * search (fits is monotonic: smaller text always fits better). Returns `min`
 * when nothing fits.
 */
export function largestFitting(max: number, min: number, fits: (px: number) => boolean): number {
  if (fits(max)) return max
  let lo = min
  let hi = max
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2)
    if (fits(mid)) lo = mid
    else hi = mid
  }
  return lo
}

// ── structure ─────────────────────────────────────────────────────────────

export type StructureBar = {
  /** Start and end as fractions of the session (0–1). */
  x0: number
  x1: number
  /** Relative intensity, 0.18–1. */
  h: number
  work: boolean
}

function lapIntensity(l: ReplayLap, sport: string, ref: { ftp: number | null; thresholdSpeed: number | null }): number | null {
  const s = l.stats
  if (!s) return null
  if (sport === 'bike') {
    const w = s.np ?? s.avgPower
    if (w && ref.ftp) return w / ref.ftp
    if (w) return w
  }
  if ((sport === 'run' || sport === 'swim') && (s.gapSpeed ?? s.avgSpeed)) {
    const v = (s.gapSpeed ?? s.avgSpeed)!
    return ref.thresholdSpeed ? v / ref.thresholdSpeed : v
  }
  return s.avgHr ?? null
}

/**
 * The session's shape as bars: one per lap, width = duration, height =
 * intensity relative to the hardest lap. Work laps (from the page's work
 * detection) are drawn solid. Null when there's nothing structured to show.
 */
export function structureBars(
  laps: ReplayLap[],
  work: Set<number>,
  sport: string,
  ref: { ftp: number | null; thresholdSpeed: number | null },
): StructureBar[] | null {
  if (laps.length < 3 || !work.size) return null
  const t0 = laps[0]!.start
  const span = laps.at(-1)!.end - t0
  if (!(span > 0)) return null
  const vals = laps.map((l) => lapIntensity(l, sport, ref))
  const known = vals.filter((v): v is number => v !== null && v > 0)
  if (!known.length) return null
  const lo = Math.min(...known)
  const hi = Math.max(...known)
  return laps.map((l, i) => {
    const v = vals[i]
    const rel = v == null || hi === lo ? 0.5 : (v - lo) / (hi - lo)
    return { x0: (l.start - t0) / span, x1: (l.end - t0) / span, h: 0.18 + 0.82 * rel, work: work.has(i) }
  })
}

/**
 * An intensity profile for steady sessions: the chosen stream averaged into
 * `buckets` bins, smoothed over ±`smooth` bins, and scaled between its 5th
 * and 95th percentile (so a stop or a sprint doesn't flatten the rest).
 * Values 0–1; null without data.
 */
export function intensityProfile(series: Array<number | null> | null, buckets = 72, smooth = 2): number[] | null {
  if (!series || series.length < buckets) return null
  const size = series.length / buckets
  const bins: number[] = []
  for (let b = 0; b < buckets; b++) {
    let sum = 0
    let n = 0
    for (let i = Math.floor(b * size); i < Math.floor((b + 1) * size); i++) {
      const v = series[i]
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        sum += v
        n++
      }
    }
    bins.push(n ? sum / n : NaN)
  }
  // A short centred moving average, so a ride reads as a skyline, not static.
  const smoothed = bins.map((_, i) => {
    let sum = 0
    let n = 0
    for (let j = i - smooth; j <= i + smooth; j++) {
      const v = bins[j]
      if (v !== undefined && Number.isFinite(v)) {
        sum += v
        n++
      }
    }
    return n ? sum / n : NaN
  })
  bins.splice(0, bins.length, ...smoothed)
  const ok = bins.filter((v) => Number.isFinite(v)).sort((a, b) => a - b)
  if (ok.length < buckets / 3) return null
  const p5 = ok[Math.floor(ok.length * 0.05)]!
  const p95 = ok[Math.min(ok.length - 1, Math.floor(ok.length * 0.95))]!
  const range = p95 - p5 || 1
  return bins.map((v) => (Number.isFinite(v) ? Math.max(0, Math.min(1, (v - p5) / range)) : 0))
}

/** SVG path for a profile as a filled skyline in a w×h box. */
export function profilePath(values: number[], w: number, h: number): string {
  if (!values.length) return ''
  const step = w / (values.length - 1 || 1)
  const pts = values.map((v, i) => `${(i * step).toFixed(1)},${(h - (0.12 + 0.88 * v) * h).toFixed(1)}`)
  return `M0,${h} L${pts.join(' L')} L${w},${h} Z`
}

/** "Sun 8 Nov 2026 · 09:14" */
export function postcardDate(dateIso: string, startTime: string | null): string {
  const d = new Date(`${dateIso.slice(0, 10)}T12:00:00Z`)
  const date = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
  return startTime ? `${date} · ${startTime.slice(11, 16)}` : date
}

/** "track-with-emma-2026-11-07.png" */
export function postcardFilename(title: string, dateIso: string): string {
  const slug = title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 40)
    .replace(/-+$/, '')
  return `${slug || 'session'}-${dateIso.slice(0, 10)}.png`
}
