/**
 * Efficiency cloud: is the athlete faster (run) or stronger (bike) at the same
 * heart rate? Pure; the server picks the points, the page regroups them per
 * range, both with these functions.
 *
 * Model: HR = a_g + slope × (x − refX), one intercept per group (month, block)
 * and ONE pooled within-group slope. Lines are therefore parallel, and a shift
 * between groups reads directly as "same HR, different pace/power". The slope
 * is fitted on the data and clamped to a plausible band; with too little spread
 * a physiological default is used (and said so).
 *
 * Point selection (validated on Laszlo's 2025–26 runs and rides):
 *   run   steady, ≥ 25 min and ≥ 4 km, GAP pace 3:30–8:00, ≤ 20 m climb per km,
 *         max HR − avg HR ≤ 20 (interval sessions sit at 24–32), no race,
 *         no interval-looking title, avg HR inside the easy/steady band.
 *   bike  ≥ 45 min with power, VI ≤ 1.25, |decoupling| ≤ 10 % when known,
 *         no race / interval title, avg HR inside the band; x = normalized power.
 *   heat  runs ≥ 25 °C and rides ≥ 28 °C (when the device recorded it) are
 *         shown hollow and left out of the fit: heat lifts HR at any pace.
 */
import type { EffCloud, EffGroup, EffPoint, EffSport, MonthPoint } from './progress'

export type EffActivity = {
  externalId: string
  date: string
  sport: string
  title: string | null
  movingTimeSec: number | null
  distanceM: number | null
  avgHr: number | null
  maxHr: number | null
  paceSecondsPerKm: number | null
  gradeAdjustedPaceSecondsPerKm: number | null
  elevationGainM: number | null
  avgPower: number | null
  weightedAvgPower: number | null
  decoupling: number | null
  avgTempC: number | null
  isRace: boolean | null
  isTrainer: boolean | null
}

export const RUN_HOT_C = 25
export const BIKE_HOT_C = 28
const INTERVAL_RE = /(\d+\s*[x×]\s*\d|\btrack\b|interval|tempo|threshold|fartlek|\breps?\b|vo2|sweet ?spot|\bftp\b|\btest\b|\brace\b|sprint|over[- ]?under|\bz[3-5]\b|strides|hill repeats|multisport|time trial)/i

/** Band of average HR that counts as easy/steady aerobic work. */
export function effBand(sport: EffSport, lthr: number | null, zone2Top: number | null): { lo: number; hi: number } {
  if (sport === 'run') {
    const lt = lthr && lthr > 120 ? lthr : 170
    return { lo: Math.round(Math.max(110, lt * 0.72)), hi: Math.round(zone2Top && zone2Top < lt ? zone2Top : lt * 0.89) }
  }
  const lt = lthr && lthr > 120 ? lthr : 165
  return { lo: Math.round(Math.max(100, lt * 0.62)), hi: Math.round(lt * 0.86) }
}

const monthKey = (d: string) => d.slice(0, 7)

/** Steady sessions inside the HR band, as cloud points (grouped by month). */
export function selectEffPoints(acts: EffActivity[], sport: EffSport, band: { lo: number; hi: number }): EffPoint[] {
  const out: EffPoint[] = []
  for (const a of acts) {
    if (a.sport !== sport || a.isRace || !a.avgHr) continue
    if (a.title && INTERVAL_RE.test(a.title)) continue
    if (a.avgHr < band.lo || a.avgHr > band.hi) continue
    const min = (a.movingTimeSec ?? 0) / 60
    let x: number
    let flag: string | null = null
    if (sport === 'run') {
      const km = (a.distanceM ?? 0) / 1000
      const pace = a.gradeAdjustedPaceSecondsPerKm ?? a.paceSecondsPerKm
      if (min < 25 || km < 4 || !pace || pace < 210 || pace > 480) continue
      if (a.elevationGainM !== null && a.elevationGainM / km > 20) continue
      if (a.maxHr && a.maxHr - a.avgHr > 20) continue
      x = pace
      if (a.avgTempC !== null && a.avgTempC >= RUN_HOT_C) flag = `hot (${Math.round(a.avgTempC)} °C)`
    } else {
      const avg = a.avgPower ?? 0
      const np = a.weightedAvgPower ?? avg
      if (min < 45 || avg < 60 || !np) continue
      if (np / avg > 1.25) continue
      if (a.decoupling !== null && Math.abs(a.decoupling) > 10) continue
      x = np
      if (a.avgTempC !== null && a.avgTempC >= BIKE_HOT_C && !a.isTrainer) flag = `hot (${Math.round(a.avgTempC)} °C)`
    }
    out.push({
      externalId: a.externalId,
      date: a.date,
      title: a.title ?? '',
      x: Math.round(x),
      hr: Math.round(a.avgHr),
      durationMin: Math.round(min),
      group: monthKey(a.date),
      used: flag === null,
      flag,
      ...(sport === 'bike' ? { trainer: a.isTrainer === true } : {}),
    })
  }
  return out.sort((p, q) => p.date.localeCompare(q.date))
}

export const DEFAULT_SLOPE: Record<EffSport, number> = { run: -0.35, bike: 0.3 }
const SLOPE_BAND: Record<EffSport, [number, number]> = { run: [-1.2, -0.08], bike: [0.08, 1.2] }

const median = (xs: number[]) => {
  if (!xs.length) return NaN
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2
}

/** Pooled within-group OLS slope of HR on x; default when unfit or implausible. */
export function pooledSlope(points: EffPoint[], sport: EffSport): { slope: number; source: 'fit' | 'default' } {
  const by = new Map<string, EffPoint[]>()
  for (const p of points) if (p.used) by.set(p.group, [...(by.get(p.group) ?? []), p])
  let sxy = 0
  let sxx = 0
  let n = 0
  for (const ps of by.values()) {
    if (ps.length < 3) continue
    const mx = ps.reduce((a, p) => a + p.x, 0) / ps.length
    const my = ps.reduce((a, p) => a + p.hr, 0) / ps.length
    for (const p of ps) {
      sxy += (p.x - mx) * (p.hr - my)
      sxx += (p.x - mx) ** 2
      n++
    }
  }
  const [lo, hi] = SLOPE_BAND[sport]
  // A pace spread under ~10 s/km (or 10 W) per group can't pin a slope down.
  if (n < 8 || sxx < n * 100) return { slope: DEFAULT_SLOPE[sport], source: 'default' }
  const s = sxy / sxx
  if (!(s >= lo && s <= hi)) return { slope: DEFAULT_SLOPE[sport], source: 'default' }
  return { slope: Math.round(s * 1000) / 1000, source: 'fit' }
}

export type GroupSpec = { key: string; label: string; from: string; to: string }

/** Parallel lines: one intercept per group with ≥ minN used points. */
export function fitGroups(
  points: EffPoint[],
  specs: GroupSpec[],
  slope: number,
  ref: { hr: number; x: number },
  minN = 4,
): EffGroup[] {
  const out: EffGroup[] = []
  for (const g of specs) {
    const ps = points.filter((p) => p.used && p.date >= g.from && p.date <= g.to)
    if (ps.length < minN) continue
    const hrAtRef = ps.reduce((a, p) => a + p.hr - slope * (p.x - ref.x), 0) / ps.length
    const xs = ps.map((p) => p.x).sort((a, b) => a - b)
    out.push({
      ...g,
      n: ps.length,
      hrAtRef: Math.round(hrAtRef * 10) / 10,
      xMin: xs[Math.floor(xs.length * 0.1)]!,
      xMax: xs[Math.ceil(xs.length * 0.9) - 1]!,
      xAtRefHr: Math.round((ref.x + (ref.hr - hrAtRef) / slope) * 10) / 10,
    })
  }
  return out
}

/** Reference HR / x: the medians of the used points (HR rounded to whole bpm). */
export function referenceOf(points: EffPoint[]): { hr: number; x: number } | null {
  const used = points.filter((p) => p.used)
  if (used.length < 3) return null
  return { hr: Math.round(median(used.map((p) => p.hr))), x: Math.round(median(used.map((p) => p.x))) }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const monthLabel = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(2, 4)}`
const lastDay = (ym: string) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).toISOString().slice(0, 10)

/**
 * Groups for a window: months when it spans ≤ 4 months, else consecutive
 * blocks of `ceil(months / 4)` months (so a chart never carries more than ~4–6 lines).
 */
export function groupSpecs(from: string, to: string): GroupSpec[] {
  const months: string[] = []
  let y = Number(from.slice(0, 4))
  let m = Number(from.slice(5, 7))
  const endKey = to.slice(0, 7)
  for (let i = 0; i < 120; i++) {
    const k = `${y}-${String(m).padStart(2, '0')}`
    months.push(k)
    if (k >= endKey) break
    m++
    if (m > 12) {
      m = 1
      y++
    }
  }
  const size = months.length <= 4 ? 1 : Math.ceil(months.length / 5)
  const specs: GroupSpec[] = []
  // Anchor blocks on the most recent month so "now" is always a full block.
  for (let end = months.length; end > 0; end -= size) {
    const start = Math.max(0, end - size)
    const ms = months.slice(start, end)
    const a = ms[0]!
    const b = ms[ms.length - 1]!
    specs.unshift({
      key: a === b ? a : `${a}..${b}`,
      label: a === b ? monthLabel(a) : a.slice(0, 4) === b.slice(0, 4) ? `${monthLabel(a).slice(0, 3)}–${monthLabel(b)}` : `${monthLabel(a)}–${monthLabel(b)}`,
      from: a === months[0] ? from : `${a}-01`,
      to: b === endKey ? to : lastDay(b),
    })
  }
  return specs
}

const clock = (sec: number) => {
  const s = Math.round(sec)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
const summerShare = (points: EffPoint[], g: EffGroup) => {
  const ps = points.filter((p) => p.used && p.date >= g.from && p.date <= g.to)
  return ps.filter((p) => ['06', '07', '08'].includes(p.date.slice(5, 7))).length / Math.max(1, ps.length)
}

/** One plain sentence comparing the first and last group at the reference HR. */
export function effSentence(sport: EffSport, points: EffPoint[], groups: EffGroup[], refHr: number): string | null {
  if (groups.length < 2) return null
  const first = groups[0]!
  const last = groups[groups.length - 1]!
  const d = last.xAtRefHr - first.xAtRefHr
  let s: string
  // A middle block far off both ends: say so, or "then → now" hides the dip.
  const mid = groups.slice(1, -1)
  const worst = mid.length
    ? mid.reduce((w, g) => (sport === 'run' ? (g.xAtRefHr > w.xAtRefHr ? g : w) : g.xAtRefHr < w.xAtRefHr ? g : w))
    : null
  const dipGap = worst ? (sport === 'run' ? Math.min(worst.xAtRefHr - first.xAtRefHr, worst.xAtRefHr - last.xAtRefHr) : Math.min(first.xAtRefHr - worst.xAtRefHr, last.xAtRefHr - worst.xAtRefHr)) : 0
  const dip = worst && dipGap >= (sport === 'run' ? 10 : 8) ? worst : null
  if (sport === 'run') {
    const delta = Math.round(-d)
    const from = `${clock(first.xAtRefHr)}/km (${first.label})`
    const to = `${clock(last.xAtRefHr)}/km (${last.label})`
    if (dip) {
      const fromLow = Math.round(dip.xAtRefHr - last.xAtRefHr)
      s = `At ${refHr} bpm you ran ${from}, slowed to ${clock(dip.xAtRefHr)}/km in ${dip.label} and now run ${to}: ${fromLow} s/km faster than at the low point${Math.abs(delta) >= 5 ? `, ${Math.abs(delta)} s/km ${delta > 0 ? 'faster' : 'slower'} than at the start` : ', back where you started'}.`
    } else if (Math.abs(delta) < 5) s = `At ${refHr} bpm your steady pace held at about ${clock(last.xAtRefHr)}/km: ${first.label} and ${last.label} are within 5 s/km.`
    else if (delta > 0) s = `At ${refHr} bpm you ran ${from} and now ${to}: ${delta} s/km faster for the same heart rate.`
    else s = `At ${refHr} bpm you ran ${from} and now ${to}: ${-delta} s/km slower for the same heart rate.`
  } else {
    const delta = Math.round(d)
    const from = `${Math.round(first.xAtRefHr)} W (${first.label})`
    const to = `${Math.round(last.xAtRefHr)} W (${last.label})`
    if (dip) {
      const fromLow = Math.round(last.xAtRefHr - dip.xAtRefHr)
      s = `At ${refHr} bpm you held ${from}, dropped to ${Math.round(dip.xAtRefHr)} W in ${dip.label} and now hold ${to}: ${fromLow > 0 ? '+' : '−'}${Math.abs(fromLow)} W on the low point${Math.abs(delta) >= 4 ? `, ${delta > 0 ? '+' : '−'}${Math.abs(delta)} W on the start` : ', back where you started'}.`
    } else if (Math.abs(delta) < 4) s = `At ${refHr} bpm you hold about ${Math.round(last.xAtRefHr)} W, the same as in ${first.label} (within 4 W).`
    else s = `At ${refHr} bpm you held ${from} and now ${to}: ${delta > 0 ? '+' : '−'}${Math.abs(delta)} W for the same heart rate.`
  }
  const gap = sport === 'run' ? Math.abs(d) >= 5 : Math.abs(d) >= 4
  const hotFirst = summerShare(points, first) >= 0.5
  const hotLast = summerShare(points, last) >= 0.5
  if (gap && hotFirst !== hotLast) s += ' Summer heat lifts heart rate, so part of the gap is the weather.'
  return s
}

/** x at refHr per month (median of points slid along the slope), months with ≥ 2 points. */
export function monthlyAtRefHr(points: EffPoint[], slope: number, refHr: number): MonthPoint[] {
  const by = new Map<string, number[]>()
  for (const p of points) {
    if (!p.used) continue
    const v = p.x + (refHr - p.hr) / slope
    by.set(p.group, [...(by.get(p.group) ?? []), v])
  }
  return [...by.entries()]
    .filter(([, vs]) => vs.length >= 2)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, vs]) => ({ month, value: Math.round(median(vs) * 10) / 10, n: vs.length }))
}

export const EFF_FILTERS: Record<EffSport, string[]> = {
  run: [
    'Steady runs of 25 min and 4 km or more; races, track and interval sessions left out',
    'Grade-adjusted pace, and no runs climbing more than 20 m per km',
    'Max HR within 20 bpm of the average (no hard surges)',
    `Runs at ${RUN_HOT_C} °C or hotter are drawn hollow and not counted`,
  ],
  bike: [
    'Rides of 45 min or more with power; races and interval sessions left out',
    'Steady: normalized power at most 25 % above average power, HR drift (decoupling) within 10 %',
    'x is normalized power; indoor and outdoor rides are compared separately (trainer and power-meter readings differ, and outdoor riding is never as steady)',
    'If you changed how your trainer measures power, indoor rides before and after the change are not comparable',
    `Outdoor rides at ${BIKE_HOT_C} °C or hotter are drawn hollow and not counted`,
  ],
}

export type BikeSource = 'indoor' | 'outdoor'
export const bikeSourceOf = (p: EffPoint): BikeSource => (p.trainer ? 'indoor' : 'outdoor')

/** The bike source with more counted rides (ties → outdoor). */
export function dominantBikeSource(points: EffPoint[]): BikeSource {
  const indoor = points.filter((p) => p.used && p.trainer).length
  const outdoor = points.filter((p) => p.used && !p.trainer).length
  return indoor > outdoor ? 'indoor' : 'outdoor'
}

/** Full cloud for a window: slope from all points, groups + sentence for the window. */
export function buildCloud(
  sport: EffSport,
  points: EffPoint[],
  band: { lo: number; hi: number },
  window: { from: string; to: string },
): EffCloud | null {
  const { slope, source } = pooledSlope(points, sport)
  const inWin = points.filter((p) => p.date >= window.from && p.date <= window.to)
  const ref = referenceOf(inWin)
  if (!ref) return null
  const groups = fitGroups(inWin, groupSpecs(window.from, window.to), slope, ref)
  return {
    sport,
    points: inWin,
    groups,
    slope,
    slopeSource: source,
    refHr: ref.hr,
    refX: ref.x,
    band,
    sentence: effSentence(sport, inWin, groups, ref.hr),
    filters: EFF_FILTERS[sport],
  }
}
