/**
 * Season Wrapped facts. Pure: plain arrays in, WrappedData out, so it can be
 * unit tested (tests/unit/wrapped.test.ts). `load.ts` fetches the inputs.
 *
 * Never reads or returns health data (HRV, sleep, resting HR, weight, cycle)
 * or notebook content: the inputs below don't carry any.
 */
import { addDaysIso } from '../../utils/date-tz'
import type { RecordCard } from '../records/types'
import {
  type HourBucket,
  type WrappedData,
  type WrappedFun,
  type WrappedLongest,
  type WrappedPr,
  type WrappedRace,
  type WrappedSport,
  type WrappedSportTotals,
  WRAPPED_SPORTS,
} from '~~/shared/schemas/wrapped'

export type WrappedActivity = {
  externalId: string
  /** YYYY-MM-DD, athlete-local. */
  date: string
  /** Local ISO start ("2026-08-30T11:30:21"), when known. */
  startTime: string | null
  sport: string
  /** Original sport name from the source (e.g. "AlpineSki"); optional. */
  rawSport?: string | null
  title: string
  movingTimeSec: number | null
  durationSec: number | null
  elapsedTimeSec: number | null
  distanceM: number | null
  /** Device elevation gain. */
  elevationGainM: number | null
  trainingLoad: number | null
  isRace: boolean | null
  /** intervals.icu feel: 1 = great … 5 = weak. */
  feel: number | null
}

export type WrappedRaceInput = { name: string; date: string; distance: string; location: string | null }

export type WrappedInput = {
  year: number
  /** Athlete-local today; the year is clipped to it. */
  today: string
  activities: WrappedActivity[]
  races: WrappedRaceInput[]
  /** Daily CTL for the year (no projection days). */
  fitness: Array<{ date: string; ctl: number }>
  records: RecordCard[]
}

// Real-world yardsticks for the "fun" comparisons. Only these, all well known:
const ENGLISH_CHANNEL_KM = 33.3 // Dover–Calais swim route
const EVEREST_M = 8849 // official height (2020 survey)
const MARATHON_KM = 42.195
const EARTH_EQUATOR_KM = 40_075
const IRONMAN_SWIM_KM = 3.8

const round1 = (v: number) => Math.round(v * 10) / 10

/**
 * Not training for a recap: lift-assisted downhill days (their "elevation gain"
 * is mostly the chairlift and one ski week would swamp the biggest week) and
 * the transition laps a multisport race adds.
 */
const EXCLUDED_RAW_SPORTS = new Set([
  // intervals.icu
  'AlpineSki', 'Snowboard', 'Transition',
  // Garmin
  'resort_skiing', 'resort_snowboarding', 'resort_skiing_snowboarding', 'transition', 'transition_v2', 'stop_watch',
])

export function wrappedSport(sport: string): WrappedSport {
  return sport === 'swim' || sport === 'bike' || sport === 'run' || sport === 'strength' ? sport : 'other'
}

function activeSec(a: WrappedActivity): number {
  return a.movingTimeSec ?? a.durationSec ?? 0
}

function parseDay(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`)
}
export function mondayOf(iso: string): string {
  const dow = parseDay(iso).getUTCDay() || 7
  return addDaysIso(iso, -(dow - 1))
}
/** 0 = Monday. */
function weekdayOf(iso: string): number {
  return ((parseDay(iso).getUTCDay() + 6) % 7)
}

export function hourBucket(hour: number): HourBucket {
  if (hour < 4 || hour >= 22) return 'night'
  if (hour < 7) return 'early'
  if (hour < 11) return 'morning'
  if (hour < 14) return 'lunch'
  if (hour < 17) return 'afternoon'
  return 'evening'
}

// ─── Value formatting for PRs ────────────────────────────────────────────────

function fmtDuration(sec: number): string {
  const s = Math.round(sec)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`
}

export function recordValueText(card: RecordCard, value: number): string {
  switch (card.unit) {
    case 'watts':
      return `${Math.round(value)} W`
    case 'duration':
      return fmtDuration(value)
    case 'distance':
      return value >= 1000 ? `${round1(value / 1000)} km` : `${Math.round(value)} m`
    case 'hours':
      return `${round1(value / 3600)} h`
    case 'load':
      return `${Math.round(value)} load`
    case 'days':
      return `${Math.round(value)} days`
    case 'ctl':
      return `CTL ${Math.round(value)}`
  }
}

const PR_SPORT: Record<string, WrappedPr['sport'] | undefined> = { bike: 'bike', run: 'run', swim: 'swim', volume: 'volume' }

/** Up to 6 all-time records set during the year, spread across disciplines. */
export function pickPrs(records: RecordCard[], year: number): WrappedPr[] {
  const from = `${year}-01-01`
  const to = `${year}-12-31`
  const byCat = new Map<string, WrappedPr[]>()
  for (const c of records) {
    const sport = PR_SPORT[c.category]
    const v = c.allTime
    if (!sport || !v?.date || v.date < from || v.date > to) continue
    const list = byCat.get(sport) ?? []
    list.push({
      id: c.id,
      label: c.label,
      valueText: recordValueText(c, v.value),
      date: v.date,
      sport,
      externalId: v.activityId,
    })
    byCat.set(sport, list)
  }
  for (const list of byCat.values()) list.sort((a, b) => (a.date < b.date ? 1 : -1))
  // Round-robin so one discipline doesn't take all six slots.
  const order = ['bike', 'run', 'swim', 'volume'].map((k) => byCat.get(k) ?? [])
  const out: WrappedPr[] = []
  for (let i = 0; out.length < 6; i++) {
    let added = false
    for (const list of order) {
      const pr = list[i]
      if (pr && out.length < 6) {
        out.push(pr)
        added = true
      }
    }
    if (!added) break
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1))
}

// ─── Races ───────────────────────────────────────────────────────────────────

const MAX_RACE_SEC = 20 * 3600

function localSeconds(startTime: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/.exec(startTime)
  if (!m) return null
  return Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!) / 1000
}

/**
 * Time of the race-day effort: a flagged race activity; else, for a multisport
 * day (≥ 2 of swim/bike/run, transitions recorded as "other"), first start to
 * last finish; else the longest single activity.
 */
export function matchRace(race: WrappedRaceInput, dayActivities: WrappedActivity[]): Pick<WrappedRace, 'timeSec' | 'externalId'> {
  const acts = dayActivities.filter((a) => a.sport !== 'strength' && activeSec(a) > 0)
  if (!acts.length) return { timeSec: null, externalId: null }
  const flagged = acts.filter((a) => a.isRace)
  const elapsed = (a: WrappedActivity) => a.elapsedTimeSec ?? a.durationSec ?? a.movingTimeSec ?? 0
  const legs = new Set(acts.map((a) => a.sport).filter((s) => s === 'swim' || s === 'bike' || s === 'run'))
  if (flagged.length === 1) {
    const a = flagged[0]!
    return { timeSec: Math.round(elapsed(a)), externalId: a.externalId }
  }
  if (legs.size >= 2) {
    const timed = acts
      .map((a) => ({ a, start: a.startTime ? localSeconds(a.startTime) : null }))
      .filter((x): x is { a: WrappedActivity; start: number } => x.start !== null)
    if (timed.length >= 2) {
      const start = Math.min(...timed.map((x) => x.start))
      const end = Math.max(...timed.map((x) => x.start + elapsed(x.a)))
      const span = end - start
      if (span > 0 && span <= MAX_RACE_SEC) {
        const longest = [...acts].sort((a, b) => elapsed(b) - elapsed(a))[0]!
        return { timeSec: Math.round(span), externalId: longest.externalId }
      }
    }
  }
  const longest = [...acts].sort((a, b) => elapsed(b) - elapsed(a))[0]!
  return { timeSec: Math.round(elapsed(longest)), externalId: longest.externalId }
}

// ─── Fun comparisons ─────────────────────────────────────────────────────────

const nf = (v: number) => (v >= 100 ? Math.round(v).toLocaleString('en-US') : String(round1(v)))

export function funFacts(bySport: Partial<Record<WrappedSport, WrappedSportTotals>>, elevationM: number, hours: number): WrappedFun[] {
  const facts: Array<WrappedFun & { score: number }> = []
  const swimKm = bySport.swim?.km ?? 0
  const bikeKm = bySport.bike?.km ?? 0
  const runKm = bySport.run?.km ?? 0
  if (swimKm >= IRONMAN_SWIM_KM) {
    const crossings = swimKm / ENGLISH_CHANNEL_KM
    facts.push(
      crossings >= 1
        ? { id: 'channel', value: round1(crossings), unit: 'x', text: `You swam ${nf(swimKm)} km, about ${round1(crossings)}× across the English Channel (${ENGLISH_CHANNEL_KM} km).`, score: 3 }
        : { id: 'ironman-swims', value: round1(swimKm / IRONMAN_SWIM_KM), unit: 'x', text: `You swam ${nf(swimKm)} km, enough for ${round1(swimKm / IRONMAN_SWIM_KM)} Ironman swims (${IRONMAN_SWIM_KM} km each).`, score: 2 },
    )
  }
  if (elevationM >= EVEREST_M / 2) {
    const e = elevationM / EVEREST_M
    facts.push({ id: 'everest', value: round1(e), unit: 'x', text: `You climbed ${nf(elevationM)} m, that is ${round1(e)} Everests (${EVEREST_M.toLocaleString('en-US')} m).`, score: 3 })
  }
  if (runKm >= MARATHON_KM) {
    const m = runKm / MARATHON_KM
    facts.push({ id: 'marathons', value: round1(m), unit: 'x', text: `You ran ${nf(runKm)} km, ${round1(m)} marathons' worth.`, score: 2 })
  }
  if (bikeKm >= EARTH_EQUATOR_KM * 0.02) {
    const pct = (bikeKm / EARTH_EQUATOR_KM) * 100
    facts.push({ id: 'earth', value: round1(pct), unit: '%', text: `You rode ${nf(bikeKm)} km, ${round1(pct)}% of the way around the Earth.`, score: pct >= 5 ? 2 : 1 })
  }
  if (hours >= 24) {
    const days = hours / 24
    facts.push({ id: 'days', value: round1(days), unit: 'days', text: `You trained ${nf(hours)} hours, ${round1(days)} full days without a break.`, score: 1 })
  }
  return facts
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map(({ score: _score, ...f }) => f)
}

// ─── Main ────────────────────────────────────────────────────────────────────

export function computeWrapped(input: WrappedInput): WrappedData {
  const { year } = input
  const from = `${year}-01-01`
  const yearEnd = `${year}-12-31`
  const to = input.today < yearEnd ? input.today : yearEnd

  const acts = input.activities.filter(
    (a) => a.date >= from && a.date <= to && !(a.rawSport && EXCLUDED_RAW_SPORTS.has(a.rawSport)) && (activeSec(a) > 0 || (a.distanceM ?? 0) > 0),
  )
  const data: WrappedData = { year, activityCount: acts.length, early: acts.length < 10 }
  if (!acts.length) return data

  // Totals + sport split
  const bySport: Partial<Record<WrappedSport, WrappedSportTotals>> = {}
  const days = new Set<string>()
  let sec = 0
  let m = 0
  let elev = 0
  for (const a of acts) {
    const s = wrappedSport(a.sport)
    const t = (bySport[s] ??= { hours: 0, km: 0, sessions: 0 })
    t.hours += activeSec(a) / 3600
    t.km += (a.distanceM ?? 0) / 1000
    t.sessions += 1
    days.add(a.date)
    sec += activeSec(a)
    m += a.distanceM ?? 0
    elev += a.elevationGainM ?? 0
  }
  for (const s of WRAPPED_SPORTS) {
    const t = bySport[s]
    if (t) {
      t.hours = round1(t.hours)
      t.km = round1(t.km)
    }
  }
  const hours = round1(sec / 3600)
  data.totals = {
    hours,
    km: round1(m / 1000),
    sessions: acts.length,
    activeDays: days.size,
    elevationM: Math.round(elev),
    bySport,
  }

  // Weeks: hours / load / sessions per Monday
  const weeks = new Map<string, { sec: number; load: number; sessions: number; bySport: Partial<Record<WrappedSport, number>> }>()
  for (const a of acts) {
    const w = mondayOf(a.date)
    const e = weeks.get(w) ?? { sec: 0, load: 0, sessions: 0, bySport: {} }
    const s = wrappedSport(a.sport)
    e.sec += activeSec(a)
    e.load += a.trainingLoad ?? 0
    e.sessions += 1
    e.bySport[s] = (e.bySport[s] ?? 0) + activeSec(a) / 3600
    weeks.set(w, e)
  }

  if (!data.early) {
    const [bwStart, bw] = [...weeks.entries()].sort((a, b) => b[1].sec - a[1].sec)[0]!
    data.biggestWeek = {
      weekStart: bwStart,
      hours: round1(bw.sec / 3600),
      load: Math.round(bw.load),
      sessions: bw.sessions,
      bySport: Object.fromEntries(Object.entries(bw.bySport).map(([k, v]) => [k, round1(v)])),
    }
  }

  // Longest ride / run / swim
  const longest: NonNullable<WrappedData['longest']> = {}
  const pickLongest = (sport: string): WrappedLongest | undefined => {
    const best = acts.filter((a) => a.sport === sport && (a.distanceM ?? 0) > 0).sort((a, b) => (b.distanceM ?? 0) - (a.distanceM ?? 0))[0]
    if (!best) return undefined
    return { distanceKm: round1((best.distanceM ?? 0) / 1000), timeSec: Math.round(activeSec(best)), date: best.date, title: best.title, externalId: best.externalId }
  }
  const ride = pickLongest('bike')
  const run = pickLongest('run')
  const swim = pickLongest('swim')
  if (ride) longest.ride = ride
  if (run) longest.run = run
  if (swim) longest.swim = swim
  if (Object.keys(longest).length) data.longest = longest

  // Fitness mountain range: the last CTL of each week
  const series = input.fitness.filter((p) => p.date >= from && p.date <= to)
  if (series.length >= 14) {
    const lastOfWeek = new Map<string, { date: string; ctl: number }>()
    for (const p of series) lastOfWeek.set(mondayOf(p.date), { date: p.date, ctl: round1(p.ctl) })
    const weekly = [...lastOfWeek.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, v]) => v)
    const peak = series.reduce((b, p) => (p.ctl > b.ctl ? p : b), series[0]!)
    if (weekly.length >= 4 && peak.ctl > 0) {
      data.fitness = {
        weekly,
        startCtl: round1(series[0]!.ctl),
        endCtl: round1(series[series.length - 1]!.ctl),
        peakCtl: round1(peak.ctl),
        peakDate: peak.date,
      }
    }
  }

  // PRs
  const prs = pickPrs(input.records, year)
  if (prs.length) data.prs = prs

  // Races in the period, matched to the race-day activity
  const races: WrappedRace[] = input.races
    .filter((r) => r.date >= from && r.date <= to)
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .map((r) => ({
      name: r.name,
      date: r.date,
      distance: r.distance,
      location: r.location,
      ...matchRace(r, acts.filter((a) => a.date === r.date)),
    }))
  if (races.length) data.races = races

  // Consistency: weeks with ≥ 3 sessions and the longest run of them
  if (!data.early) {
    const firstMonday = mondayOf(from)
    let strong = 0
    let streak = 0
    let longestStreak = 0
    let total = 0
    const flags: boolean[] = []
    for (let w = firstMonday; w <= to; w = addDaysIso(w, 7)) {
      total += 1
      flags.push((weeks.get(w)?.sessions ?? 0) >= 3)
      if ((weeks.get(w)?.sessions ?? 0) >= 3) {
        strong += 1
        streak += 1
        longestStreak = Math.max(longestStreak, streak)
      } else streak = 0
    }
    data.consistency = { strongWeeks: strong, totalWeeks: total, longestStreakWeeks: longestStreak, weeks: flags }

    // Rhythm
    const byWeekday = [0, 0, 0, 0, 0, 0, 0]
    const buckets = new Map<HourBucket, number>()
    for (const a of acts) {
      if (activeSec(a) < 20 * 60) continue
      byWeekday[weekdayOf(a.date)]! += 1
      const hour = a.startTime ? Number(a.startTime.slice(11, 13)) : NaN
      if (Number.isFinite(hour)) buckets.set(hourBucket(hour), (buckets.get(hourBucket(hour)) ?? 0) + 1)
    }
    const topBucket = [...buckets.entries()].sort((a, b) => b[1] - a[1])[0]
    const topDay = byWeekday.indexOf(Math.max(...byWeekday))
    if (topBucket && byWeekday[topDay]! > 0) {
      data.rhythm = { hourBucket: topBucket[0], weekday: topDay, byWeekday }
    }

    const fun = funFacts(bySport, data.totals.elevationM, hours)
    if (fun.length) data.fun = fun
  }

  // Best-feeling session (athlete rated it "great" on intervals.icu), the longest of them
  const great = acts.filter((a) => a.feel === 1 && activeSec(a) >= 20 * 60).sort((a, b) => activeSec(b) - activeSec(a))[0]
  if (great) data.feel = { date: great.date, title: great.title, sport: great.sport, externalId: great.externalId }

  return data
}

