import type { IntensityResponse, IntensityWeek, PhaseBand } from '~~/shared/progress'

/**
 * Weekly intensity mix in three zones (below LT1 / between / above LT2), from
 * intervals.icu's time-in-zone: power zones for rides (Z1–2 | Z3–4 | Z5+, i.e.
 * < 75 % | 75–105 % | > 105 % FTP; the Sweet-spot bucket overlaps and is
 * skipped), HR zones for runs and anything else (Z1–2 | Z3–4 | Z5+, LT2 =
 * LTHR at the Z4/Z5 edge). Swims are left out: pool HR is unreliable. Pure.
 *
 * Garmin-only rows carry no zone times: they count as `unzoned` minutes.
 */

export type IntensityActivity = {
  date: string
  sport: string
  movingTimeSec: number | null
  /** intervals power zone times `[{ id, secs }]` (stored as powerZoneTimesSec). */
  zoneTimes: unknown
  hrZoneTimes: number[] | null
}

/** Intended mix per plan phase (polarised-leaning endurance defaults). */
export const PHASE_TARGET: Record<string, { low: number; mid: number; high: number }> = {
  base: { low: 0.85, mid: 0.1, high: 0.05 },
  build: { low: 0.8, mid: 0.12, high: 0.08 },
  peak: { low: 0.78, mid: 0.12, high: 0.1 },
  taper: { low: 0.8, mid: 0.1, high: 0.1 },
  recovery: { low: 0.92, mid: 0.06, high: 0.02 },
}

const mondayOf = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`)
  return new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86_400_000).toISOString().slice(0, 10)
}

export function splitZones(a: IntensityActivity): { low: number; mid: number; high: number } | null {
  if (a.sport === 'bike' && Array.isArray(a.zoneTimes)) {
    const z = new Map<string, number>()
    for (const e of a.zoneTimes as Array<{ id?: unknown; secs?: unknown }>) {
      if (typeof e?.id === 'string' && typeof e.secs === 'number') z.set(e.id, e.secs)
    }
    const g = (ids: string[]) => ids.reduce((s, id) => s + (z.get(id) ?? 0), 0) / 60
    const out = { low: g(['Z1', 'Z2']), mid: g(['Z3', 'Z4']), high: g(['Z5', 'Z6', 'Z7']) }
    if (out.low + out.mid + out.high > 1) return out
  }
  const h = a.hrZoneTimes
  if (h && h.length >= 4) {
    const s = (from: number, to: number) => h.slice(from, to).reduce((x, y) => x + y, 0) / 60
    const out = { low: s(0, 2), mid: s(2, 4), high: s(4, h.length) }
    if (out.low + out.mid + out.high > 1) return out
  }
  return null
}

export function buildIntensity(acts: IntensityActivity[], phases: PhaseBand[], today: string, weeks = 26): IntensityResponse {
  const thisMonday = mondayOf(today)
  const from = new Date(Date.parse(`${thisMonday}T00:00:00Z`) - (weeks - 1) * 7 * 86_400_000).toISOString().slice(0, 10)
  const by = new Map<string, IntensityWeek>()
  for (let i = 0; i < weeks; i++) {
    const ws = new Date(Date.parse(`${from}T00:00:00Z`) + i * 7 * 86_400_000).toISOString().slice(0, 10)
    const ph = phases.find((p) => p.start <= addDays(ws, 3) && p.end >= addDays(ws, 3))?.phase ?? null
    by.set(ws, { weekStart: ws, low: 0, mid: 0, high: 0, unzoned: 0, phase: ph, target: ph ? (PHASE_TARGET[ph] ?? null) : null })
  }
  for (const a of acts) {
    if (a.date < from || a.date > today || a.sport === 'swim') continue
    if (!['bike', 'run', 'ski', 'other'].includes(a.sport)) continue
    const w = by.get(mondayOf(a.date))
    if (!w) continue
    const z = splitZones(a)
    if (z) {
      w.low += z.low
      w.mid += z.mid
      w.high += z.high
    } else w.unzoned += (a.movingTimeSec ?? 0) / 60
  }
  const r = (n: number) => Math.round(n)
  return {
    weeks: [...by.values()].map((w) => ({ ...w, low: r(w.low), mid: r(w.mid), high: r(w.high), unzoned: r(w.unzoned) })),
    note: 'Rides use power zones (below 75 % / 75–105 % / above 105 % of FTP), runs use heart-rate zones (LT2 = your threshold HR). Swims are left out: pool HR is unreliable.',
  }
}

function addDays(iso: string, n: number) {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
}
