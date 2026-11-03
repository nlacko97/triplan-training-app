/**
 * Durability summary — pure aggregation of per-activity durability records
 * into the stats-page payload: points, rolling trend, season summary, kJ-fade
 * table and plain-language interpretation.
 */
import { median } from './metrics'
import type {
  DurabilityPoint,
  DurabilityRecord,
  DurabilitySport,
  DurabilityTrendPoint,
  DurationBucketSummary,
  KjFadeRow,
  SportSeasonSummary,
} from './types'

export type DurabilityCandidate = {
  externalId: string
  date: string
  sport: DurabilitySport
  title: string
  durationSec: number
  isTrainer: boolean
  isRace: boolean
  /** intervals.icu's own Pw:HR / Pa:HR % from the activity payload. */
  payloadDecoupling: number | null
  /** Where the streams come from: intervals.icu (default) or the stored Garmin FIT file. */
  source?: 'intervals' | 'garmin'
}

export const DURABLE_DECOUPLING_PCT = 5
const TREND_WINDOW_DAYS = 28

const r1 = (v: number) => Math.round(v * 10) / 10

export function toPoint(c: DurabilityCandidate, rec: DurabilityRecord | undefined): DurabilityPoint {
  const base = {
    externalId: c.externalId,
    date: c.date,
    sport: c.sport,
    title: c.title,
    durationSec: c.durationSec,
    isTrainer: c.isTrainer,
    isRace: c.isRace,
  }
  if (rec?.status === 'ok') {
    return {
      ...base,
      durationSec: rec.movingSec || c.durationSec,
      source: 'streams',
      outputKind: rec.outputKind,
      decouplingPct: rec.decouplingPct,
      fadePct: rec.fadeAtMatchedHr?.pct ?? null,
      hrDriftBpm: rec.hrDriftAtMatchedOutput?.bpm ?? null,
      durabilityIndex: rec.durabilityIndex?.ratio ?? null,
      cadenceFadePct: rec.cadenceFade?.pct ?? null,
      totalKj: rec.totalKj,
      kj: rec.kj,
      efSeries: rec.segments.map((s) => s.ef),
      flags: rec.flags,
    }
  }
  const fallback = c.payloadDecoupling !== null ? r1(c.payloadDecoupling) : null
  return {
    ...base,
    source: fallback !== null ? 'payload' : rec ? 'unavailable' : 'pending',
    outputKind: fallback !== null ? (c.sport === 'bike' ? 'power' : 'speed') : null,
    decouplingPct: fallback,
    fadePct: null,
    hrDriftBpm: null,
    durabilityIndex: null,
    cadenceFadePct: null,
    totalKj: null,
    kj: null,
    efSeries: [],
    flags: [...(c.isTrainer ? (['trainer'] as const) : []), ...(c.isRace ? (['race'] as const) : [])],
  }
}

/** Points whose decoupling is trustworthy for trends (steady, not a race). */
function trendable(p: DurabilityPoint): boolean {
  return p.decouplingPct !== null && !p.flags.includes('intervals')
}

function dayDiff(a: string, b: string): number {
  return Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000)
}

/** Trailing 28-day mean decoupling per sport, evaluated at each session. */
export function buildTrend(points: DurabilityPoint[]): DurabilityTrendPoint[] {
  const out: DurabilityTrendPoint[] = []
  for (const sport of ['bike', 'run'] as const) {
    const ps = points.filter((p) => p.sport === sport && trendable(p)).sort((a, b) => a.date.localeCompare(b.date))
    for (const p of ps) {
      const win = ps.filter((q) => q.date <= p.date && dayDiff(p.date, q.date) < TREND_WINDOW_DAYS)
      const vals = win.map((q) => q.decouplingPct!)
      out.push({ date: p.date, sport, decouplingPct: r1(vals.reduce((s, v) => s + v, 0) / vals.length), n: vals.length })
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date))
}

const BUCKETS: Record<DurabilitySport, { label: string; minSec: number; maxSec: number | null }[]> = {
  bike: [
    { label: '1.5–2h', minSec: 5400, maxSec: 7200 },
    { label: '2–3h', minSec: 7200, maxSec: 10800 },
    { label: '3h+', minSec: 10800, maxSec: null },
  ],
  run: [
    { label: '1–1.5h', minSec: 3600, maxSec: 5400 },
    { label: '1.5–2h', minSec: 5400, maxSec: 7200 },
    { label: '2h+', minSec: 7200, maxSec: null },
  ],
}

function shareUnder5(vals: number[]): number | null {
  if (vals.length === 0) return null
  return Math.round((vals.filter((v) => v < DURABLE_DECOUPLING_PCT).length / vals.length) * 100) / 100
}

const nums = (xs: (number | null)[]) => xs.filter((x): x is number => x !== null)
const rmed = (xs: (number | null)[], digits = 1) => {
  const m = median(nums(xs))
  if (m === null) return null
  const f = 10 ** digits
  return Math.round(m * f) / f
}

export function buildSportSeason(points: DurabilityPoint[], sport: DurabilitySport): SportSeasonSummary | null {
  const ps = points.filter((p) => p.sport === sport)
  if (ps.length === 0) return null
  const good = ps.filter(trendable)
  const dec = good.map((p) => p.decouplingPct!)
  // Duration buckets: clip a session's duration to the moving time we measured.
  // Bucket boundaries tolerate ~5% under (a "3h" ride with 2h52 moving counts).
  const buckets: DurationBucketSummary[] = BUCKETS[sport].map((b) => {
    const inB = good.filter(
      (p) => p.durationSec >= b.minSec * 0.95 && (b.maxSec === null || p.durationSec < b.maxSec * 0.95),
    )
    const v = inB.map((p) => p.decouplingPct!)
    return { ...b, n: v.length, medianDecouplingPct: rmed(v), shareUnder5: shareUnder5(v) }
  })
  const durable = good.filter((p) => p.decouplingPct! < DURABLE_DECOUPLING_PCT)
  return {
    sport,
    sessions: ps.length,
    withMetrics: ps.filter((p) => p.source === 'streams').length,
    medianDecouplingPct: rmed(dec),
    shareUnder5: shareUnder5(dec),
    medianFadePct: rmed(ps.map((p) => p.fadePct)),
    medianHrDriftBpm: rmed(ps.map((p) => p.hrDriftBpm)),
    medianDurabilityIndex: rmed(
      ps.map((p) => p.durabilityIndex),
      3,
    ),
    medianCadenceFadePct: rmed(ps.map((p) => p.cadenceFadePct)),
    buckets,
    longestDurableSec: durable.length ? Math.max(...durable.map((p) => p.durationSec)) : null,
  }
}

/**
 * Season kJ-fade: the best 5/20-min power across the window, fresh (0 kJ) vs
 * after 1k/2k/3k kJ of work — the "power curve after X kJ" durability read.
 */
export function buildKjFade(points: DurabilityPoint[]): KjFadeRow[] | null {
  const withKj = points.filter((p) => p.kj && p.kj.length > 0)
  if (withKj.length === 0) return null
  const thresholds = [...new Set(withKj.flatMap((p) => p.kj!.map((b) => b.kj)))].sort((a, b) => a - b)
  const rows = thresholds.map((kj) => {
    let best5: number | null = null
    let best20: number | null = null
    let from20: string | null = null
    for (const p of withKj) {
      const b = p.kj!.find((x) => x.kj === kj)
      if (!b) continue
      if (b.best5 !== null && (best5 === null || b.best5 > best5)) best5 = b.best5
      if (b.best20 !== null && (best20 === null || b.best20 > best20)) {
        best20 = b.best20
        from20 = p.externalId
      }
    }
    return { kj, best5, best20, from20 }
  })
  const fresh = rows.find((r) => r.kj === 0)
  return rows.map((r) => ({
    ...r,
    pct5: fresh?.best5 && r.best5 !== null ? Math.round((r.best5 / fresh.best5) * 100) : null,
    pct20: fresh?.best20 && r.best20 !== null ? Math.round((r.best20 / fresh.best20) * 100) : null,
  }))
}

function fmtHours(sec: number): string {
  const h = sec / 3600
  return h >= 10 ? `${Math.round(h)}h` : `${r1(h)}h`.replace('.0h', 'h')
}

/** Plain-language read of the window. Each entry is one sentence. */
export function buildInterpretation(
  bike: SportSeasonSummary | null,
  run: SportSeasonSummary | null,
  kjFade: KjFadeRow[] | null,
  trend: DurabilityTrendPoint[],
): string[] {
  const out: string[] = []

  if (bike && bike.medianDecouplingPct !== null) {
    const longest = [...bike.buckets].reverse().find((b) => b.n >= 2 && b.medianDecouplingPct !== null)
    if (longest) {
      const m = longest.medianDecouplingPct!
      out.push(
        m < DURABLE_DECOUPLING_PCT
          ? `Bike decoupling under 5% for ${longest.label} rides (median ${m}%) — durable.`
          : m < 10
            ? `Bike decoupling drifts to ${m}% on ${longest.label} rides — moderate fade; long-course pacing will feel it late.`
            : `Bike decoupling is ${m}% on ${longest.label} rides — aerobic durability is the limiter for long-course.`,
      )
    } else {
      out.push(`Bike decoupling median ${bike.medianDecouplingPct}% across ${bike.sessions} long rides.`)
    }
  }

  if (kjFade) {
    const fresh = kjFade.find((r) => r.kj === 0)
    const deepest = [...kjFade].reverse().find((r) => r.kj > 0 && r.pct20 !== null)
    if (fresh?.best20 && deepest) {
      const verdict =
        deepest.pct20! >= 95 ? 'excellent' : deepest.pct20! >= 90 ? 'solid' : deepest.pct20! >= 85 ? 'some fade' : 'a clear fade'
      out.push(
        `Best 20-min power after ${deepest.kj} kJ is ${deepest.pct20}% of fresh (${deepest.best20} W vs ${fresh.best20} W) — ${verdict}.`,
      )
    }
    const maxKj = Math.max(...kjFade.filter((r) => r.best5 !== null).map((r) => r.kj))
    if (maxKj < 3000) {
      out.push(
        `No ride in this window got past ${maxKj + 1000} kJ of work — an Ironman bike is roughly 3,000–4,000 kJ, so late-race durability is still untested.`,
      )
    }
  }

  if (run && (run.medianHrDriftBpm !== null || run.medianDurabilityIndex !== null)) {
    const parts: string[] = []
    if (run.medianHrDriftBpm !== null) {
      parts.push(
        `HR drifts ${run.medianHrDriftBpm >= 0 ? '+' : ''}${run.medianHrDriftBpm} bpm at matched pace late in long runs`,
      )
    }
    if (run.medianDurabilityIndex !== null) {
      const pct = Math.round(run.medianDurabilityIndex * 100)
      parts.push(
        pct > 101
          ? `final-quarter pace is ${pct}% of the first (negative splits — you finish faster than you start)`
          : pct >= 97
            ? `final-quarter pace holds at ${pct}% of the first`
            : `final-quarter pace fades to ${pct}% of the first`,
      )
    }
    out.push(`Run: ${parts.join('; ')}.`)
    if (run.medianCadenceFadePct !== null && run.medianCadenceFadePct <= -3) {
      out.push(`Run cadence drops ${Math.abs(run.medianCadenceFadePct)}% late — form is fading, not just the engine.`)
    }
  }

  for (const sport of ['bike', 'run'] as const) {
    const t = trend.filter((p) => p.sport === sport)
    if (t.length < 6) continue
    const first = t[Math.min(2, t.length - 1)]!.decouplingPct
    const last = t[t.length - 1]!.decouplingPct
    const d = last - first
    if (Math.abs(d) >= 2) {
      out.push(
        `${sport === 'bike' ? 'Bike' : 'Run'} decoupling trend ${d < 0 ? 'improving' : 'worsening'}: ${first}% → ${last}% (28-day average).`,
      )
    }
  }

  if (bike?.longestDurableSec) {
    out.push(`Longest ride with decoupling under 5%: ${fmtHours(bike.longestDurableSec)} moving.`)
  }

  return out
}
