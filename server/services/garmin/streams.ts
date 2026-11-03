import FitParser from 'fit-file-parser'
import type { LoadStreams } from '~~/shared/load'

/** Below this speed a land sample counts as stopped (≈ 1 km/h). */
const MOVING_SPEED_MS = 0.3

/**
 * Activity types where standing still is part of the effort (lift queues,
 * court time, paddling breaks): HR load counts every timer-running sample.
 * Everything else counts only samples above MOVING_SPEED_MS when a speed
 * channel exists. Pool swims count active lengths only (wall rests excluded).
 * Verified per type against intervals.icu hr_load on 650 activities.
 */
const TIMER_BASED = /ski|snowboard|basketball|kayak|paddl|tennis|soccer|football|volleyball|climb|boulder|strength|yoga|pilates|hiit/

/**
 * FIT `record` messages → aligned per-sample arrays (seconds from the first
 * record). Gaps in `time` are a paused timer; the load engine treats gaps over
 * 10 s as no effort. `moving` (set by `withMovingMask`) marks samples that
 * count toward HR load.
 */
export type FitStreams = LoadStreams & {
  /** Epoch ms of time 0. */
  startMs: number
  speed: Array<number | null>
  altitude: Array<number | null>
  distance: Array<number | null>
  /** Display-only channels (activity page): cadence as recorded, GPS fix in degrees. */
  cadence: Array<number | null>
  lat: Array<number | null>
  lng: Array<number | null>
  /** Active pool lengths, [start, end] seconds. */
  activeLengths: Array<[number, number]>
  /** Pool length (m) of a pool swim, from the FIT session. */
  poolLengthM: number | null
  /** Timer-running windows from FIT timer events, [start, end] seconds. */
  timerWindows: Array<[number, number]>
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const ms = (v: unknown): number => (v instanceof Date ? v.getTime() : typeof v === 'string' ? Date.parse(v) : NaN)

export async function parseFitStreams(fit: Buffer): Promise<FitStreams> {
  const data = await new Promise<Record<string, unknown>>((resolve, reject) => {
    new FitParser({ force: true, mode: 'list', lengthUnit: 'm', speedUnit: 'm/s' }).parse(
      Buffer.from(new Uint8Array(fit)),
      (err, d) => (err || !d ? reject(new Error(err ?? 'empty FIT')) : resolve(d as unknown as Record<string, unknown>)),
    )
  })
  const records = (Array.isArray(data.records) ? data.records : []) as Record<string, unknown>[]
  const out: FitStreams = {
    startMs: NaN,
    time: [],
    hr: [],
    power: [],
    speed: [],
    altitude: [],
    distance: [],
    cadence: [],
    lat: [],
    lng: [],
    activeLengths: [],
    timerWindows: [],
    poolLengthM: null,
  }
  for (const r of records) {
    const ts = ms(r.timestamp)
    if (!Number.isFinite(ts)) continue
    if (!Number.isFinite(out.startMs)) out.startMs = ts
    out.time.push((ts - out.startMs) / 1000)
    out.hr!.push(num(r.heart_rate))
    out.power!.push(num(r.power))
    out.speed.push(num(r.enhanced_speed) ?? num(r.speed))
    out.altitude.push(num(r.enhanced_altitude) ?? num(r.altitude))
    out.distance.push(num(r.distance))
    out.cadence.push(num(r.cadence))
    out.lat.push(num(r.position_lat))
    out.lng.push(num(r.position_long))
  }
  const rel = (v: unknown) => (ms(v) - out.startMs) / 1000

  const sessions = (Array.isArray(data.sessions) ? data.sessions : []) as Record<string, unknown>[]
  out.poolLengthM = num(sessions[0]?.pool_length)

  const lengths = (Array.isArray(data.lengths) ? data.lengths : []) as Record<string, unknown>[]
  out.activeLengths = lengths
    .filter((l) => l.length_type === 'active')
    .map((l) => [rel(l.start_time), rel(l.start_time) + (num(l.total_elapsed_time) ?? 0)] as [number, number])
    .filter(([s]) => Number.isFinite(s))

  const events = (Array.isArray(data.events) ? data.events : []) as Record<string, unknown>[]
  let open: number | null = null
  for (const e of events) {
    if (e.event !== 'timer') continue
    const t = rel(e.timestamp)
    if (!Number.isFinite(t)) continue
    if (e.event_type === 'start') open ??= t
    else if (typeof e.event_type === 'string' && e.event_type.startsWith('stop') && open !== null) {
      out.timerWindows.push([open, t])
      open = null
    }
  }
  if (open !== null) out.timerWindows.push([open, Infinity])

  if (!out.hr!.some((v) => v !== null)) delete out.hr
  if (!out.power!.some((v) => v !== null)) delete out.power
  return out
}

/** Samples within [fromSec, toSec] (seconds from the file start), re-based to 0. */
export function sliceStreams(s: FitStreams, fromSec: number, toSec: number): FitStreams {
  const idx: number[] = []
  s.time.forEach((t, i) => {
    if (t >= fromSec && t <= toSec) idx.push(i)
  })
  const pick = <T,>(a: T[]) => idx.map((i) => a[i]!)
  const shift = (w: Array<[number, number]>) =>
    w
      .filter(([a, b]) => b >= fromSec && a <= toSec)
      .map(([a, b]) => [Math.max(a, fromSec) - fromSec, Math.min(b, toSec) - fromSec] as [number, number])
  return {
    startMs: s.startMs + fromSec * 1000,
    time: idx.map((i) => s.time[i]! - fromSec),
    hr: s.hr ? pick(s.hr) : undefined,
    power: s.power ? pick(s.power) : undefined,
    speed: pick(s.speed),
    altitude: pick(s.altitude),
    distance: pick(s.distance),
    cadence: pick(s.cadence),
    lat: pick(s.lat),
    lng: pick(s.lng),
    activeLengths: shift(s.activeLengths),
    timerWindows: shift(s.timerWindows),
    poolLengthM: s.poolLengthM,
  }
}

/**
 * Distance stream of a pool swim. Pool-swim records carry no distance, only
 * the FIT length messages do: distance grows linearly through each active
 * length and holds still between them, so wall rests show as a flat line (as
 * in intervals.icu's stream). Null when the samples have their own distance
 * or it's not a pool swim.
 */
export function poolDistance(s: FitStreams): Array<number | null> | null {
  const pool = s.poolLengthM
  if (!pool || !s.activeLengths.length || s.distance.some((v) => v !== null)) return null
  const lengths = [...s.activeLengths].sort((a, b) => a[0] - b[0])
  let k = 0
  return s.time.map((t) => {
    while (k < lengths.length && lengths[k]![1] <= t) k++
    const cur = lengths[k]
    const frac = cur && t > cur[0] && cur[1] > cur[0] ? (t - cur[0]) / (cur[1] - cur[0]) : 0
    return Math.round((k + frac) * pool * 100) / 100
  })
}

const inside = (w: Array<[number, number]>) => {
  let j = 0
  return (t: number) => {
    while (j < w.length && w[j]![1] < t) j++
    return j < w.length && t >= w[j]![0]
  }
}

/** Set `moving` for HR load according to the activity type (see TIMER_BASED). */
export function withMovingMask(s: FitStreams, typeKey: string | null | undefined): FitStreams {
  const k = (typeKey ?? '').toLowerCase()
  let moving: boolean[] | undefined
  if (s.activeLengths.length) moving = s.time.map(inside(s.activeLengths))
  else if (TIMER_BASED.test(k)) moving = s.timerWindows.length ? s.time.map(inside(s.timerWindows)) : undefined
  else if (s.speed.some((v) => v !== null && v > 0)) moving = s.speed.map((v) => v !== null && v > MOVING_SPEED_MS)
  return { ...s, moving }
}

/**
 * The activity's own samples. A multisport leg's FIT is the whole race file,
 * so its window (startTimeGMT + elapsed) is cut out; null when that window
 * can't be resolved.
 */
export function activityStreams(s: FitStreams, summary: Record<string, unknown>): FitStreams | null {
  if (summary.parentId === undefined || summary.parentId === null) return s
  const startMs = Date.parse(`${String(summary.startTimeGMT).replace(' ', 'T')}Z`)
  const len = num(summary.elapsedDuration) ?? num(summary.movingDuration) ?? num(summary.duration) ?? 0
  if (!Number.isFinite(startMs) || !(len > 0)) return null
  const from = (startMs - s.startMs) / 1000
  return sliceStreams(s, from, from + len)
}
