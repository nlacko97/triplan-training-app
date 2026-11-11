/**
 * Deterministic health insights. Every insight is a pure function of the
 * per-day records, states the numbers behind it, and is only emitted when it
 * clears a minimum sample size and an effect-size / significance bar.
 * Ranked by `strength` (0..1; test-statistic based, see each block).
 */
import { insightConfidence, type HealthDay, type Insight, type MetricTrend } from '../../../shared/health'
import { mean, nums, pearson, percentile, round, sd, welchT } from './stats'

const WEEK = 7
const SLEEP_TARGET_H = 7.5

const clamp01 = (v: number) => Math.max(0, Math.min(1, v))
const sign = (v: number, dec = 0) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(round(v, dec)).toFixed(dec)}`
const hm = (min: number) => {
  const m = Math.round(Math.abs(min))
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ''}`.trim() : `${m} min`
}

export type InsightOptions = {
  /** Restrict the statistical (sample-based) insights to the last N days. */
  rangeDays: number | null
  trends: MetricTrend[]
}

function weeklyMeans(days: HealthDay[], pick: (d: HealthDay) => number | null, weeks: number): Array<number | null> {
  const out: Array<number | null> = []
  for (let w = 0; w < weeks; w++) {
    const end = days.length - w * WEEK
    const vals = nums(days.slice(Math.max(0, end - WEEK), end).map(pick))
    out.push(vals.length >= 3 ? mean(vals) : null)
  }
  return out // newest first
}

function streak(weekly: Array<number | null>, dir: 'up' | 'down'): number {
  let n = 0
  for (let i = 0; i < weekly.length - 1; i++) {
    const a = weekly[i]
    const b = weekly[i + 1]
    if (a == null || b == null) break
    if (dir === 'up' ? a > b : a < b) n++
    else break
  }
  return n
}

export function computeInsights(all: HealthDay[], opts: InsightOptions): Insight[] {
  const out: Insight[] = []
  if (all.length < 14) return out
  const sample = opts.rangeDays ? all.slice(-opts.rangeDays) : all
  const rangeLabel = opts.rangeDays ? `last ${opts.rangeDays} days` : 'all history'

  /* ── 1. HRV / RHR: last 7 days vs the 60 days before ── */
  for (const m of ['hrv', 'rhr'] as const) {
    const pick = (d: HealthDay) => d[m]
    const cur = nums(all.slice(-WEEK).map(pick))
    const base = nums(all.slice(-WEEK - 60, -WEEK).map(pick))
    if (cur.length < 4 || base.length < 20) continue
    const cm = mean(cur)!
    const bm = mean(base)!
    const bs = Math.max(sd(base) ?? 0, bm * (m === 'hrv' ? 0.04 : 0.02))
    const z = (cm - bm) / bs
    const pct = ((cm - bm) / bm) * 100
    if (Math.abs(z) < 0.75 && Math.abs(pct) < 5) continue
    const weekly = weeklyMeans(all, pick, 5)
    const rising = streak(weekly, 'up')
    const falling = streak(weekly, 'down')
    const good = m === 'hrv' ? z > 0 : z < 0
    const name = m === 'hrv' ? 'HRV' : 'Resting HR'
    const unit = m === 'hrv' ? 'ms' : 'bpm'
    const trendStreak = rising >= 2 ? ` and rising for ${rising + 1} weeks` : falling >= 2 ? ` and falling for ${falling + 1} weeks` : ''
    const dirWord = cm > bm ? 'above' : 'below'
    out.push({
      id: `${m}-vs-baseline`,
      tone: good ? 'positive' : 'warn',
      category: 'baseline',
      title: `${name} is ${Math.abs(round(pct, 0))}% ${dirWord} your 60-day baseline${trendStreak}`,
      detail: `7-day average ${round(cm, 1)} ${unit} vs ${round(bm, 1)} ${unit} over the 60 days before.${
        m === 'hrv' && !good ? ' A sustained dip usually means accumulated fatigue, illness or stress.' : ''
      }`,
      n: cur.length + base.length,
      confidence: Math.abs(z) >= 2 ? 'very likely real' : Math.abs(z) >= 1.25 ? 'likely real' : 'worth watching',
      numbers: `${sign(z, 1)} SD from the baseline mean · ${cur.length} readings this week, ${base.length} in the baseline`,
      strength: clamp01(Math.abs(z) / 2.5),
    })
  }

  /* ── 2. Short sleep → HRV that morning ── */
  {
    const short: number[] = []
    const ok: number[] = []
    for (const d of sample) {
      const pct = d.refs.hrv.deltaPct
      if (d.sleepSec === null || pct === null) continue
      ;(d.sleepSec < 7 * 3600 ? short : ok).push(pct)
    }
    if (short.length >= 10 && ok.length >= 10) {
      const t = welchT(short, ok)!
      const diff = mean(short)! - mean(ok)!
      if (Math.abs(t) >= 2 && Math.abs(diff) >= 2) {
        out.push({
          id: 'short-sleep-hrv',
          tone: diff < 0 ? 'warn' : 'info',
          category: 'sleep',
          title: `Sleep under 7 h is followed by HRV ${sign(diff, 0)}% vs normal-sleep mornings`,
          detail: `After ${short.length} short nights HRV averaged ${sign(mean(short)!, 1)}% vs the 60-day baseline; after ${ok.length} nights of 7 h+ it averaged ${sign(mean(ok)!, 1)}% (${rangeLabel}).`,
          n: short.length + ok.length,
          confidence: insightConfidence({ t }),
          numbers: `Welch's t = ${round(t, 1)} · ${short.length} short vs ${ok.length} normal nights · ${rangeLabel}`,
          strength: clamp01(Math.abs(t) / 5),
        })
      }
    }
  }

  /* ── 3. Hard days → next-day RHR / HRV ── */
  const loads = nums(sample.map((d) => (d.load > 0 ? d.load : null)))
  if (loads.length >= 20) {
    const thr = Math.max(60, Math.round(percentile(loads, 0.8)!))
    for (const m of ['rhr', 'hrv'] as const) {
      const after: number[] = []
      const rest: number[] = []
      for (let i = 0; i < sample.length - 1; i++) {
        const today = sample[i]!
        const next = sample[i + 1]!
        let v: number | null = null
        if (m === 'rhr' && next.rhr !== null && next.refs.rhr.base60 !== null) v = next.rhr - next.refs.rhr.base60
        if (m === 'hrv') v = next.refs.hrv.deltaPct
        if (v === null) continue
        ;(today.load >= thr ? after : rest).push(v)
      }
      if (after.length < 8 || rest.length < 20) continue
      const t = welchT(after, rest)!
      const diff = mean(after)! - mean(rest)!
      const minEffect = m === 'rhr' ? 0.8 : 3
      if (Math.abs(t) < 2 || Math.abs(diff) < minEffect) continue
      const bad = m === 'rhr' ? diff > 0 : diff < 0
      out.push({
        id: `hard-day-${m}`,
        tone: bad ? 'warn' : 'info',
        category: 'load',
        title:
          m === 'rhr'
            ? `Hard days (load ≥ ${thr}) are followed by RHR ${sign(diff, 1)} bpm`
            : `Hard days (load ≥ ${thr}) are followed by HRV ${sign(diff, 0)}%`,
        detail: `Morning after ${after.length} hard days vs ${rest.length} other days: ${
          m === 'rhr' ? `${sign(diff, 1)} bpm vs baseline` : `${sign(diff, 1)}% vs baseline`
        } (${rangeLabel}). Hard = your top 20% of training days by load.`,
        n: after.length + rest.length,
        confidence: insightConfidence({ t }),
        numbers: `Welch's t = ${round(t, 1)} · ${after.length} hard days vs ${rest.length} others · load threshold ${thr} (80th percentile) · ${rangeLabel}`,
        strength: clamp01(Math.abs(t) / 5),
      })
    }
  }

  /* ── 4. Lagged load → HRV response ── */
  {
    let best: { lag: number; r: number; n: number } | null = null
    for (const lag of [1, 2]) {
      const xs: number[] = []
      const ys: number[] = []
      for (let i = 0; i + lag < sample.length; i++) {
        const y = sample[i + lag]!.refs.hrv.deltaPct
        if (y === null) continue
        xs.push(sample[i]!.load)
        ys.push(y)
      }
      if (xs.length < 40) continue
      const r = pearson(xs, ys)
      if (r !== null && (!best || Math.abs(r) > Math.abs(best.r))) best = { lag, r, n: xs.length }
    }
    if (best && Math.abs(best.r) >= 0.15) {
      const negative = best.r < 0
      out.push({
        id: 'load-hrv-lag',
        tone: 'info',
        category: 'load',
        title: negative
          ? `Your HRV responds to training load ${best.lag} day${best.lag > 1 ? 's' : ''} later`
          : `Higher training load goes with higher HRV ${best.lag} day${best.lag > 1 ? 's' : ''} later`,
        detail: `${negative ? 'The bigger the day, the lower your HRV' : 'Bigger days go with higher HRV'} ${best.lag} day${best.lag > 1 ? 's' : ''} later, across ${best.n} days (${rangeLabel}). ${
          negative ? 'Bigger days cost you more recovery; use this lag when you stack hard sessions.' : 'You tend to rebound rather than suffer after big days.'
        }`,
        n: best.n,
        confidence: insightConfidence({ r: best.r, n: best.n }),
        numbers: `Pearson r = ${round(best.r, 2)} between daily load and HRV vs baseline ${best.lag} day${best.lag > 1 ? 's' : ''} later · ${best.n} day pairs · ${rangeLabel}`,
        strength: clamp01(Math.abs(best.r) / 0.5),
      })
    }
  }

  /* ── 5. Weekend vs weekday sleep (records dated Sat/Sun = Fri/Sat nights) ── */
  {
    const we: number[] = []
    const wd: number[] = []
    for (const d of sample) {
      if (d.sleepSec === null) continue
      const dow = new Date(`${d.date}T00:00:00Z`).getUTCDay()
      ;(dow === 0 || dow === 6 ? we : wd).push(d.sleepSec / 60)
    }
    if (we.length >= 8 && wd.length >= 20) {
      const diff = mean(we)! - mean(wd)!
      const t = welchT(we, wd)!
      if (Math.abs(diff) >= 20 && Math.abs(t) >= 2) {
        out.push({
          id: 'weekend-sleep',
          tone: 'info',
          category: 'pattern',
          title: `Weekend sleep is ${hm(diff)} ${diff > 0 ? 'longer' : 'shorter'} than weekdays`,
          detail: `Sat/Sun mornings average ${hm(mean(we)!)} (n=${we.length}) vs ${hm(mean(wd)!)} on weekdays (n=${wd.length}; ${rangeLabel}).${
            diff > 0 ? ' A consistent gap suggests weekday sleep debt.' : ''
          }`,
          n: we.length + wd.length,
          confidence: insightConfidence({ t }),
          numbers: `Welch's t = ${round(t, 1)} · ${we.length} weekend vs ${wd.length} weekday mornings · ${rangeLabel}`,
          strength: clamp01(Math.abs(t) / 5),
        })
      }
    }
  }

  /* ── 6. Day-of-week patterns (HRV vs baseline, sleep duration) ── */
  const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
  for (const m of ['hrv', 'sleep'] as const) {
    const groups: number[][] = Array.from({ length: 7 }, () => [])
    for (const d of sample) {
      const v = m === 'hrv' ? d.refs.hrv.deltaPct : d.sleepSec === null ? null : d.sleepSec / 60
      if (v === null) continue
      groups[new Date(`${d.date}T00:00:00Z`).getUTCDay()]!.push(v)
    }
    let found: { dow: number; diff: number; t: number; n: number; avg: number } | null = null
    for (let g = 0; g < 7; g++) {
      const a = groups[g]!
      const b = groups.filter((_, k) => k !== g).flat()
      if (a.length < 8 || b.length < 30) continue
      const t = welchT(a, b)!
      const diff = mean(a)! - mean(b)!
      if (!found || Math.abs(t) > Math.abs(found.t)) found = { dow: g, diff, t, n: a.length, avg: mean(a)! }
    }
    // 7 comparisons → stricter bar (|t| >= 2.7) plus a minimum effect size.
    if (found && Math.abs(found.t) >= 2.7 && Math.abs(found.diff) >= (m === 'hrv' ? 3 : 20)) {
      const day = DOW[found.dow]!
      out.push({
        id: `dow-${m}`,
        tone: 'info',
        category: 'pattern',
        title:
          m === 'hrv'
            ? `${day} is your ${found.diff < 0 ? 'lowest' : 'highest'}-HRV morning (${sign(found.diff, 0)}% vs other days)`
            : `You sleep ${hm(found.diff)} ${found.diff < 0 ? 'less' : 'more'} on ${day} mornings`,
        detail:
          m === 'hrv'
            ? `HRV on ${day}s averages ${sign(found.avg, 1)}% vs your 60-day baseline across ${found.n} ${day}s (${rangeLabel}). Look at what happens the day before.`
            : `${day}-morning records average ${hm(found.avg)} across ${found.n} ${day}s (${rangeLabel}).`,
        n: found.n,
        // Seven weekdays were tested: hold the pattern to a stricter bar.
        confidence: insightConfidence({ t: Math.abs(found.t) - 0.7 }),
        numbers: `Welch's t = ${round(found.t, 1)} (${day} vs the other six days; best of 7 comparisons, so the bar is |t| ≥ 2.7) · ${found.n} ${day}s · ${rangeLabel}`,
        strength: clamp01(Math.abs(found.t) / 6),
      })
    }
  }

  /* ── 7. Sleep consistency + debt ── */
  {
    const last30 = nums(all.slice(-30).map((d) => (d.sleepSec === null ? null : d.sleepSec / 60)))
    const prev30 = nums(all.slice(-60, -30).map((d) => (d.sleepSec === null ? null : d.sleepSec / 60)))
    if (last30.length >= 14) {
      const s = sd(last30)!
      const prevS = prev30.length >= 14 ? sd(prev30)! : null
      const cmp = prevS === null ? '' : ` Previous 30 days: ±${hm(prevS)}.`
      if (s >= 75 || s <= 40) {
        out.push({
          id: 'sleep-consistency',
          tone: s <= 40 ? 'positive' : 'warn',
          category: 'sleep',
          title: s <= 40 ? `Very consistent sleep duration (±${hm(s)})` : `Sleep duration swings by ±${hm(s)} night to night`,
          detail: `Standard deviation of sleep duration over the last 30 days is ${hm(s)} (n=${last30.length}; bedtime isn't recorded, so duration is the proxy).${cmp}`,
          n: last30.length,
          strength: clamp01(Math.abs(s - 57) / 40),
        })
      }
      const wk = nums(all.slice(-WEEK).map((d) => (d.sleepSec === null ? null : d.sleepSec / 3600)))
      if (wk.length >= 5) {
        const deficit = (SLEEP_TARGET_H - mean(wk)!) * 60
        if (deficit >= 30) {
          out.push({
            id: 'sleep-debt',
            tone: 'warn',
            category: 'sleep',
            title: `Averaging ${hm(deficit)} under a ${SLEEP_TARGET_H} h target this week`,
            detail: `Last ${wk.length} nights average ${round(mean(wk)!, 1)} h; that is ${hm(deficit * wk.length)} of cumulative shortfall.`,
            n: wk.length,
            strength: clamp01(deficit / 120),
          })
        }
      }
    }
  }

  /* ── 8. Significant trends (90-day window, Mann-Kendall) ── */
  const t90 = (key: string) => opts.trends.find((t) => t.key === key)?.windows.find((w) => w.days === 90)
  const ctlNow = all[all.length - 1]?.ctl ?? null
  const ctl90ago = all[all.length - 91]?.ctl ?? null
  const ctlDelta = ctlNow !== null && ctl90ago !== null ? ctlNow - ctl90ago : null
  for (const t of opts.trends) {
    if (t.key === 'ctl' || t.key === 'atl') continue
    const w = t90(t.key)
    if (!w || !w.significant || w.mkZ === null || w.slopePerDay === null || w.n < 12) continue
    const total = w.slopePerDay * 89 // fitted change across the window
    const dispUnit = t.key === 'sleepSec' ? 'h' : t.unit
    const nm = t.label
    let title = `${nm} ${total > 0 ? 'up' : 'down'} ${Math.abs(round(total, t.decimals === 0 ? 0 : 1))}${dispUnit ? ` ${dispUnit}` : ''} over 90 days`
    let detail = `Fitted change across 90 days: ${sign(total, t.decimals === 0 ? 0 : 1)}${dispUnit ? ` ${dispUnit}` : ''} (${w.n} readings). The 90-day average is ${round(w.mean!, t.decimals)}${w.prevMean !== null ? ` (previous 90 days: ${round(w.prevMean, t.decimals)})` : ''}; the trend is measured within the window, so it can differ from that comparison.`
    if (t.key === 'rhr' && ctlDelta !== null && Math.abs(ctlDelta) >= 5) {
      title += ` as fitness ${ctlDelta > 0 ? 'rose' : 'fell'} (CTL ${sign(ctlDelta, 0)})`
      detail += ` CTL moved ${sign(ctlDelta, 0)} (${round(ctl90ago!, 0)} → ${round(ctlNow!, 0)}) over the same period.`
    }
    out.push({
      id: `trend-${t.key}`,
      tone: w.favourable === null ? 'info' : w.favourable ? 'positive' : 'warn',
      category: t.key === 'rhr' || t.key === 'vo2max' ? 'fitness' : t.key === 'weightKg' ? 'fitness' : 'sleep',
      title,
      detail,
      n: w.n,
      confidence: insightConfidence({ z: w.mkZ }),
      numbers: `Mann-Kendall Z = ${w.mkZ} (trend test; |Z| ≥ 1.96 counts as significant) · ${w.n} readings in 90 days`,
      strength: clamp01(Math.abs(w.mkZ) / 6),
    })
  }

  return out.sort((a, b) => b.strength - a.strength)
}
