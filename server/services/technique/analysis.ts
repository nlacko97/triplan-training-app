/**
 * Technique & efficiency analysis. Pure functions over normalized activities
 * (+ their FIT summaries): no I/O, no Date.now(), so the page, the per-activity
 * card and the tests share one implementation.
 *
 * Running dynamics change with speed (faster = shorter contact, longer step),
 * so raw trends mix "ran faster" with "ran better". Each metric is therefore
 * regressed on the athlete's own pace, and technique is judged by the residual
 * (what is left after pace explains its share).
 */
import type { Activity } from '../sync/normalize'
import type { FitLapForm, FitSummary } from '../sync/fitSummary'
import type {
  BikeRow,
  DeviceWeek,
  FormMetricKey,
  PaceAdjusted,
  RunDrift,
  RunFormRow,
  SweatRow,
  SwimRow,
  TechniqueInsight,
} from '../../../shared/technique'
import { mean, median, nums, pearson, round, sd, welchT } from './stats'

export type ActivityInput = { externalId: string; activity: Activity; fit: FitSummary | null }

const MS_DAY = 86_400_000
const dayNum = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / MS_DAY)
const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

export function weekStart(iso: string): string {
  const d = dayNum(iso)
  const dow = (d + 3) % 7 // Mon = 0 (1970-01-01 was a Thursday)
  return new Date((d - dow) * MS_DAY).toISOString().slice(0, 10)
}

/* ── Run rows ─────────────────────────────────────────────────────────── */

const MIN_RUN_KM = 3
const PACE_RANGE = { min: 210, max: 480 } // s/km, sanity band for steady running

export function buildRunRows(items: ActivityInput[]): RunFormRow[] {
  const rows: RunFormRow[] = []
  for (const { externalId, activity: a } of items) {
    if (a.sport !== 'run' || a.isRace) continue
    const km = (a.distanceM ?? 0) / 1000
    const pace = a.gradeAdjustedPaceSecondsPerKm ?? a.paceSecondsPerKm
    if (km < MIN_RUN_KM || !pace || pace < PACE_RANGE.min || pace > PACE_RANGE.max) continue
    if (a.groundContactMs === null && a.verticalOscillationMm === null && a.stepLengthM === null) continue
    const speed = a.avgSpeed
    rows.push({
      externalId,
      date: a.date,
      title: a.title,
      distanceKm: round(km, 2),
      durationMin: round((a.movingTimeSec ?? a.durationSec ?? 0) / 60, 1),
      paceSecPerKm: round(pace, 1),
      avgHr: a.avgHr,
      cadence: a.avgCadence,
      gctMs: a.groundContactMs,
      balancePct: a.groundContactBalancePct,
      voMm: a.verticalOscillationMm,
      vrPct: a.verticalRatioPct,
      stepM: a.stepLengthM,
      power: a.runPowerW,
      // GAP speed (m/min) ÷ average HR; intervals.icu sends no EF for runs.
      ef: a.avgHr && a.avgHr > 60 ? round(60000 / pace / a.avgHr, 3) : null,
      costJPerM: a.runPowerW && speed && speed > 0 ? round(a.runPowerW / speed, 1) : null,
    })
  }
  return rows.sort((x, y) => x.date.localeCompare(y.date))
}

/* ── Pace regression ──────────────────────────────────────────────────── */

type Fit = { slope: number; intercept: number; r2: number; resSd: number; n: number }

export function ols(xs: number[], ys: number[]): Fit | null {
  const n = xs.length
  if (n < 8 || n !== ys.length) return null
  const mx = mean(xs)!
  const my = mean(ys)!
  let sxx = 0
  let sxy = 0
  let syy = 0
  for (let i = 0; i < n; i++) {
    sxx += (xs[i]! - mx) ** 2
    sxy += (xs[i]! - mx) * (ys[i]! - my)
    syy += (ys[i]! - my) ** 2
  }
  if (sxx < 1e-9) return null
  const slope = sxy / sxx
  const intercept = my - slope * mx
  let sse = 0
  for (let i = 0; i < n; i++) sse += (ys[i]! - (intercept + slope * xs[i]!)) ** 2
  return { slope, intercept, r2: syy > 0 ? 1 - sse / syy : 0, resSd: Math.sqrt(sse / Math.max(1, n - 2)), n }
}

export const METRICS: Record<
  FormMetricKey,
  { label: string; unit: string; dec: number; read: (r: RunFormRow) => number | null; better: 'lower' | 'higher' | 'neutral'; minEffect: number }
> = {
  gct: { label: 'Ground contact', unit: 'ms', dec: 0, read: (r) => r.gctMs, better: 'lower', minEffect: 4 },
  vo: { label: 'Vertical oscillation', unit: 'mm', dec: 1, read: (r) => r.voMm, better: 'lower', minEffect: 2 },
  vr: { label: 'Vertical ratio', unit: '%', dec: 2, read: (r) => r.vrPct, better: 'lower', minEffect: 0.3 },
  step: { label: 'Step length', unit: 'm', dec: 2, read: (r) => r.stepM, better: 'neutral', minEffect: 0.03 },
  cadence: { label: 'Cadence', unit: 'spm', dec: 0, read: (r) => r.cadence, better: 'neutral', minEffect: 3 },
  balance: { label: 'L/R balance', unit: '% left', dec: 1, read: (r) => r.balancePct, better: 'neutral', minEffect: 1 },
}
const REGRESSED: FormMetricKey[] = ['gct', 'vo', 'vr', 'step', 'cadence']
const REFERENCE_PACES = [330, 300, 270] // 5:30, 5:00, 4:30 /km

const fitMetric = (rows: RunFormRow[], key: FormMetricKey): Fit | null => {
  const xs: number[] = []
  const ys: number[] = []
  for (const r of rows) {
    const y = METRICS[key].read(r)
    if (y !== null) {
      xs.push(r.paceSecPerKm / 60)
      ys.push(y)
    }
  }
  return ols(xs, ys)
}

export function paceAdjust(rows: RunFormRow[], today: string, windows = { recent: 28, previous: 84 }): PaceAdjusted[] {
  const out: PaceAdjusted[] = []
  const t = dayNum(today)
  for (const key of REGRESSED) {
    const f = fitMetric(rows, key)
    if (!f) continue
    const res = (days: [number, number]) => {
      const v: number[] = []
      for (const r of rows) {
        const x = METRICS[key].read(r)
        const age = t - dayNum(r.date)
        if (x === null || age < days[0] || age >= days[1]) continue
        v.push(x - (f.intercept + f.slope * (r.paceSecPerKm / 60)))
      }
      return { meanResidual: mean(v), n: v.length }
    }
    const recent = res([0, windows.recent])
    const prev = res([windows.recent, windows.previous])
    out.push({
      metric: key,
      slopePerMinKm: f.slope,
      intercept: f.intercept,
      r2: f.r2,
      residualSd: f.resSd,
      n: f.n,
      atPace: REFERENCE_PACES.map((p) => ({ paceSecPerKm: p, value: f.intercept + f.slope * (p / 60) })),
      recent: { days: windows.recent, ...recent },
      previous: { days: windows.previous - windows.recent, ...prev },
    })
  }
  return out
}

/* ── Weekly series ────────────────────────────────────────────────────── */

export function weeklyForm(rows: RunFormRow[], adj: PaceAdjusted[]) {
  const by = new Map<string, RunFormRow[]>()
  for (const r of rows) {
    const k = weekStart(r.date)
    by.set(k, [...(by.get(k) ?? []), r])
  }
  const resid = (key: FormMetricKey, r: RunFormRow) => {
    const a = adj.find((x) => x.metric === key)
    const v = METRICS[key].read(r)
    return a && v !== null ? v - (a.intercept + a.slopePerMinKm * (r.paceSecPerKm / 60)) : null
  }
  return [...by.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([weekStartIso, rs]) => {
      const m = (f: (r: RunFormRow) => number | null, d = 1) => {
        const v = mean(nums(rs.map(f)))
        return v === null ? null : round(v, d)
      }
      return {
        weekStart: weekStartIso,
        n: rs.length,
        pace: m((r) => r.paceSecPerKm, 0),
        hr: m((r) => r.avgHr, 0),
        gct: m((r) => r.gctMs, 0),
        vo: m((r) => r.voMm, 1),
        vr: m((r) => r.vrPct, 2),
        step: m((r) => r.stepM, 3),
        cadence: m((r) => r.cadence, 0),
        gctRes: m((r) => resid('gct', r), 1),
        voRes: m((r) => resid('vo', r), 2),
        vrRes: m((r) => resid('vr', r), 3),
        ef: m((r) => r.ef, 2),
        cost: m((r) => r.costJPerM, 1),
      }
    })
}

export function balanceStats(rows: RunFormRow[]) {
  const v = nums(rows.map((r) => r.balancePct))
  if (v.length < 8) return null
  return { meanPct: round(mean(v)!, 2), sdPct: round(sd(v) ?? 0, 2), n: v.length }
}

/* ── Within-run drift (per-km laps from the FIT file) ─────────────────── */

const pct = (a: number | null, b: number | null) => (a === null || b === null || a === 0 ? null : round(((b - a) / a) * 100, 1))
const avg = (v: Array<number | null>) => mean(nums(v))

/** First third vs last third of full-length laps. Needs ≥ 4 comparable laps. */
export function runDrift(laps: FitLapForm[] | null | undefined): RunDrift | null {
  if (!laps) return null
  const full = laps.filter((l) => (l.distanceM ?? 0) >= 800 && (l.timerSec ?? 0) > 0)
  if (full.length < 4) return null
  const third = Math.max(1, Math.floor(full.length / 3))
  const a = full.slice(0, third)
  const b = full.slice(-third)
  const pace = (ls: FitLapForm[]) => avg(ls.map((l) => (l.distanceM && l.timerSec ? l.timerSec / (l.distanceM / 1000) : null)))
  return {
    laps: full.length,
    gctPct: pct(avg(a.map((l) => l.groundContactMs)), avg(b.map((l) => l.groundContactMs))),
    voPct: pct(avg(a.map((l) => l.verticalOscillationMm)), avg(b.map((l) => l.verticalOscillationMm))),
    stepPct: pct(avg(a.map((l) => l.stepLengthM)), avg(b.map((l) => l.stepLengthM))),
    cadencePct: pct(avg(a.map((l) => l.avgCadence)), avg(b.map((l) => l.avgCadence))),
    hrPct: pct(avg(a.map((l) => l.avgHr)), avg(b.map((l) => l.avgHr))),
    pacePct: pct(pace(a), pace(b)),
  }
}

export const lapsOf = (fit: FitSummary | null): FitLapForm[] | null => (fit?.status === 'ok' ? fit.laps : null)

/* ── Swim ─────────────────────────────────────────────────────────────── */

export function buildSwimRows(items: ActivityInput[]): SwimRow[] {
  const rows: SwimRow[] = []
  for (const { externalId, activity: a, fit } of items) {
    if (a.sport !== 'swim' || a.swimStrokesPerLength === null || a.swimSecPerLength === null) continue
    const pool = a.swimPoolLengthM
    if (!pool || pool < 15) continue
    const per50 = 50 / pool
    const strokes50 = a.swimStrokesPerLength * per50
    const sec50 = a.swimSecPerLength * per50
    const lengths = fit?.status === 'ok' && fit.swim ? fit.swim.lengths.length : 0
    rows.push({
      externalId,
      date: a.date,
      title: a.title,
      poolLengthM: pool,
      strokesPer50: round(strokes50, 1),
      secPer50: round(sec50, 1),
      swolf50: Math.round(strokes50 + sec50),
      strokeLengthM: round(50 / strokes50, 2),
      strokeRate: a.avgCadence,
      paceSecPer100: a.avgSpeed && a.avgSpeed > 0 ? round(100 / a.avgSpeed, 1) : null,
      lengths,
    })
  }
  return rows.sort((x, y) => x.date.localeCompare(y.date))
}

/* ── Bike ─────────────────────────────────────────────────────────────── */

export function buildBikeRows(items: ActivityInput[]): BikeRow[] {
  return items
    .filter(({ activity: a }) => a.sport === 'bike' && (a.movingTimeSec ?? 0) >= 1200)
    .map(({ externalId, activity: a }) => ({
      externalId,
      date: a.date,
      title: a.title,
      durationMin: round((a.movingTimeSec ?? 0) / 60, 0),
      avgPower: a.avgPower,
      avgHr: a.avgHr,
      cadence: a.avgCadence,
      ef: a.efficiencyFactor,
      decoupling: a.decoupling,
      tempC: a.avgTempC,
      isTrainer: a.isTrainer === true,
    }))
    .sort((x, y) => x.date.localeCompare(y.date))
}

/* ── Garmin training effect + sweat ───────────────────────────────────── */

export function deviceWeeks(items: ActivityInput[]): DeviceWeek[] {
  const by = new Map<string, Activity[]>()
  for (const { activity: a } of items) {
    if (a.trainingEffectAerobic === null) continue
    const k = weekStart(a.date)
    by.set(k, [...(by.get(k) ?? []), a])
  }
  return [...by.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([w, as]) => ({
      weekStart: w,
      sessions: as.length,
      teAerobic: round(mean(nums(as.map((a) => a.trainingEffectAerobic)))!, 2),
      teAnaerobic: round(mean(nums(as.map((a) => a.trainingEffectAnaerobic))) ?? 0, 2),
      hardSessions: as.filter((a) => (a.trainingEffectAerobic ?? 0) >= 4 || (a.trainingEffectAnaerobic ?? 0) >= 3).length,
    }))
}

export function buildSweatRows(items: ActivityInput[]): SweatRow[] {
  const rows: SweatRow[] = []
  for (const { externalId, activity: a } of items) {
    if (!a.estSweatLossMl || a.sport === 'swim') continue
    const hours = (a.movingTimeSec ?? a.durationSec ?? 0) / 3600
    if (hours < 0.5) continue
    rows.push({
      externalId,
      date: a.date,
      sport: a.sport,
      title: a.title,
      durationMin: round(hours * 60, 0),
      sweatMl: Math.round(a.estSweatLossMl),
      mlPerHour: Math.round(a.estSweatLossMl / hours),
      tempC: a.avgTempC,
      avgHr: a.avgHr,
    })
  }
  return rows.sort((x, y) => x.date.localeCompare(y.date))
}

/* ── Insights ─────────────────────────────────────────────────────────── */

export function techniqueInsights(input: {
  today: string
  run: RunFormRow[]
  adjusted: PaceAdjusted[]
  drifts: { drift: RunDrift; distanceKm: number }[]
  balance: ReturnType<typeof balanceStats>
  swim: SwimRow[]
  sweat: SweatRow[]
  weekly: ReturnType<typeof weeklyForm>
}): TechniqueInsight[] {
  const out: TechniqueInsight[] = []
  const t = dayNum(input.today)
  const dir = (m: FormMetricKey, delta: number): 'positive' | 'warn' | 'info' => {
    const b = METRICS[m].better
    if (b === 'neutral') return 'info'
    return (b === 'lower') === delta < 0 ? 'positive' : 'warn'
  }

  // 1. Pace-adjusted form change, recent 4 weeks vs the 8 weeks before.
  for (const a of input.adjusted) {
    const def = METRICS[a.metric]
    const get = (lo: number, hi: number) =>
      nums(
        input.run.map((r) => {
          const age = t - dayNum(r.date)
          const x = def.read(r)
          return age >= lo && age < hi && x !== null ? x - (a.intercept + a.slopePerMinKm * (r.paceSecPerKm / 60)) : null
        }),
      )
    const recent = get(0, a.recent.days)
    const prev = get(a.recent.days, a.recent.days + a.previous.days)
    if (recent.length < 4 || prev.length < 6) continue
    const tt = welchT(recent, prev)
    const diff = mean(recent)! - mean(prev)!
    if (tt === null || Math.abs(tt) < 2 || Math.abs(diff) < def.minEffect) continue
    const sgn = diff > 0 ? '+' : '−'
    out.push({
      id: `run-${a.metric}-adjusted`,
      sport: 'run',
      tone: dir(a.metric, diff),
      title: `${def.label} ${diff < 0 ? 'down' : 'up'} ${Math.abs(round(diff, def.dec))} ${def.unit} at the same pace`,
      detail: `Last ${a.recent.days} days ${sgn}${Math.abs(round(diff, def.dec + 1))} ${def.unit} vs the ${a.previous.days} days before, after removing the effect of pace (n = ${recent.length} vs ${prev.length} runs, t = ${round(tt, 1)}).${
        def.better === 'neutral' ? ' Neutral on its own: read with cadence and step length together.' : ''
      }`,
      n: recent.length + prev.length,
      strength: clamp01(Math.abs(tt) / 5),
    })
  }

  // 2. Left/right balance.
  if (input.balance && input.balance.n >= 10) {
    const off = input.balance.meanPct - 50
    if (Math.abs(off) >= 1.2) {
      out.push({
        id: 'run-balance',
        sport: 'run',
        tone: Math.abs(off) >= 2 ? 'warn' : 'info',
        title: `Ground contact favours your ${off > 0 ? 'left' : 'right'} foot (${round(input.balance.meanPct, 1)} / ${round(100 - input.balance.meanPct, 1)})`,
        detail: `Average over ${input.balance.n} runs; run-to-run SD ${input.balance.sdPct} pts. Up to ~1 pt either side is normal. A steady gap beyond 2 can go with a niggle, a tight side or a leg-length / footwear difference. Worth cross-checking against any knee or hip complaints.`,
        n: input.balance.n,
        strength: clamp01(Math.abs(off) / 4),
      })
    }
  }

  // 3. Late-run form fade on long runs.
  const long = input.drifts.filter((d) => d.distanceKm >= 10)
  if (long.length >= 4) {
    const step = nums(long.map((d) => d.drift.stepPct))
    const gct = nums(long.map((d) => d.drift.gctPct))
    const ms = mean(step)
    const mg = mean(gct)
    if ((ms !== null && ms <= -2) || (mg !== null && mg >= 3)) {
      out.push({
        id: 'run-form-fade',
        sport: 'run',
        tone: 'warn',
        title: 'Running form fades late in long runs',
        detail: `Across ${long.length} runs of 10 km+: step length ${ms === null ? 'n/a' : `${round(ms, 1)}%`}, ground contact ${mg === null ? 'n/a' : `${mg > 0 ? '+' : ''}${round(mg, 1)}%`} from the first to the last third. This is the muscular durability that sets a late-race pace; long runs finishing at goal pace train it.`,
        n: long.length,
        strength: clamp01(Math.max(Math.abs(ms ?? 0) / 6, Math.abs(mg ?? 0) / 8)),
      })
    }
  }

  // 4. Running economy (power per speed) and efficiency factor.
  for (const k of ['cost', 'ef'] as const) {
    const get = (lo: number, hi: number) =>
      nums(
        input.run
          .filter((r) => {
            const age = t - dayNum(r.date)
            return age >= lo && age < hi
          })
          .map((r) => (k === 'cost' ? r.costJPerM : r.ef)),
      )
    const recent = get(0, 28)
    const prev = get(28, 112)
    if (recent.length < 4 || prev.length < 8) continue
    const change = ((mean(recent)! - mean(prev)!) / mean(prev)!) * 100
    const tt = welchT(recent, prev)
    if (tt === null || Math.abs(tt) < 2 || Math.abs(change) < 2) continue
    const good = k === 'cost' ? change < 0 : change > 0
    out.push({
      id: `run-${k}`,
      sport: 'run',
      tone: good ? 'positive' : 'warn',
      title:
        k === 'cost'
          ? `Running economy ${good ? 'improved' : 'slipped'} ${Math.abs(round(change, 1))}%`
          : `Aerobic efficiency ${good ? 'up' : 'down'} ${Math.abs(round(change, 1))}%`,
      detail:
        k === 'cost'
          ? `Run power per unit of speed is ${round(mean(recent)!, 1)} J/m over the last 4 weeks vs ${round(mean(prev)!, 1)} J/m over the 12 weeks before (n = ${recent.length} vs ${prev.length}, t = ${round(tt, 1)}). Lower means fewer watts for the same speed.`
          : `Efficiency factor (grade-adjusted speed ÷ HR) is ${round(mean(recent)!, 2)} vs ${round(mean(prev)!, 2)} (n = ${recent.length} vs ${prev.length}, t = ${round(tt, 1)}). It moves with heat, fatigue and session mix as well as fitness.`,
      n: recent.length + prev.length,
      strength: clamp01(Math.abs(tt) / 5) * 0.8,
    })
  }

  // 5. Swim stroke economy.
  if (input.swim.length >= 8) {
    const recent = input.swim.filter((r) => t - dayNum(r.date) < 42)
    const prev = input.swim.filter((r) => t - dayNum(r.date) >= 42 && t - dayNum(r.date) < 180)
    if (recent.length >= 3 && prev.length >= 4) {
      const d = mean(recent.map((r) => r.strokesPer50))! - mean(prev.map((r) => r.strokesPer50))!
      const sl = mean(recent.map((r) => r.strokeLengthM))! - mean(prev.map((r) => r.strokeLengthM))!
      if (Math.abs(d) >= 1.5) {
        out.push({
          id: 'swim-strokes',
          sport: 'swim',
          tone: d < 0 ? 'positive' : 'warn',
          title: `Freestyle strokes per 50 m ${d < 0 ? 'down' : 'up'} ${Math.abs(round(d, 1))}`,
          detail: `${round(mean(recent.map((r) => r.strokesPer50))!, 1)} per 50 m over the last 6 weeks (${recent.length} swims) vs ${round(mean(prev.map((r) => r.strokesPer50))!, 1)} before (${prev.length} swims); distance per stroke ${sl >= 0 ? '+' : '−'}${Math.abs(round(sl, 2))} m. Counts exclude drill and kick lengths.`,
          n: recent.length + prev.length,
          strength: clamp01(Math.abs(d) / 5),
        })
      }
    }
  }

  // 6. Sweat rate vs temperature.
  const sw = input.sweat.filter((r) => r.tempC !== null)
  const rate = nums(input.sweat.map((r) => r.mlPerHour))
  if (rate.length >= 10) {
    const med = median(rate)!
    const r = sw.length >= 10 ? pearson(sw.map((x) => x.tempC!), sw.map((x) => x.mlPerHour)) : null
    out.push({
      id: 'sweat-rate',
      sport: 'all',
      tone: 'info',
      title: `Typical sweat rate ~${round(med / 1000, 2)} L/h`,
      detail: `Median of ${rate.length} sessions (Garmin estimate from HR, temperature and intensity; treat as a trend, not a measurement).${
        r !== null && r >= 0.3 ? ` It rises with temperature (r = ${round(r, 2)}, n = ${sw.length}): plan fluids by session temperature, not a flat number.` : ''
      }`,
      n: rate.length,
      strength: 0.3,
    })
  }

  return out.sort((a, b) => b.strength - a.strength)
}
