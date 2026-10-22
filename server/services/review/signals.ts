import type { ReviewSignals, WeeklyReviewMetrics } from './types'

/**
 * Tier-3 personalisation: fold the last few weekly reviews into a handful of
 * short adherence / response signals the plan generator can read. Pure — the
 * DB wrapper is `summarizeRecentReviews` in ./service.
 */

const DOW = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const MIN_WEEKS = 2

type Slot = { due: number; missed: number }

function mean(xs: number[]): number | null {
  return xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null
}

export function signalsFromReviews(reviews: WeeklyReviewMetrics[]): ReviewSignals | null {
  const weeks = reviews.filter((r) => r.complete)
  if (weeks.length < MIN_WEEKS) return null

  const signals: string[] = []
  const stats: ReviewSignals['stats'] = {
    avgVolumeCompliancePct: mean(
      weeks.map((w) => w.volume.compliancePct).filter((v): v is number => v !== null),
    ),
    keyCompliancePct: mean(
      weeks.map((w) => w.compliance.key.pct).filter((v): v is number => v !== null),
    ),
    easyCreepWeeks: weeks.filter((w) => w.intensity.easyCreepSessions > 0).length,
    thresholdWeeks: weeks.filter(
      (w) => w.intensity.actualModel === 'threshold' && w.intensity.plannedModel !== 'threshold',
    ).length,
  }

  /* Skipped weekday + sport slots (e.g. "skips Tue swims"). */
  const slots = new Map<string, Slot>()
  for (const w of weeks) {
    for (const s of w.sessions) {
      if (s.status === 'pending' || !['swim', 'bike', 'run'].includes(s.type)) continue
      const k = `${s.dayOfWeek}|${s.type}`
      const slot = slots.get(k) ?? { due: 0, missed: 0 }
      slot.due += 1
      if (s.status === 'missed') slot.missed += 1
      slots.set(k, slot)
    }
  }
  const skipped = [...slots.entries()]
    .filter(([, v]) => v.missed >= 2 && v.missed / v.due >= 0.5)
    .sort((a, b) => b[1].missed - a[1].missed)
    .slice(0, 2)
  for (const [k, v] of skipped) {
    const [dow, type] = k.split('|')
    signals.push(`skips ${DOW[Number(dow)]} ${type}s (missed ${v.missed} of last ${v.due})`)
  }

  /* Long-session compliance, per sport. */
  for (const sport of ['run', 'bike'] as const) {
    const longs = weeks.flatMap((w) =>
      w.sessions.filter((s) => s.category === 'long' && s.type === sport && s.status !== 'pending'),
    )
    if (longs.length >= 2) {
      const done = longs.filter((s) => s.status === 'completed').length
      const p = Math.round((done / longs.length) * 100)
      if (p <= 70) signals.push(`long-${sport} compliance ${p}% (${done}/${longs.length})`)
    }
  }

  if (stats.keyCompliancePct !== null && stats.keyCompliancePct < 75) {
    signals.push(`key-session compliance ${stats.keyCompliancePct}%`)
  }
  if (stats.avgVolumeCompliancePct !== null) {
    if (stats.avgVolumeCompliancePct < 80) {
      signals.push(`delivers ~${stats.avgVolumeCompliancePct}% of planned volume`)
    } else if (stats.avgVolumeCompliancePct > 112) {
      signals.push(`exceeds planned volume (~${stats.avgVolumeCompliancePct}%)`)
    }
  }
  if (stats.easyCreepWeeks >= 2 && stats.easyCreepWeeks / weeks.length >= 0.4) {
    signals.push(`easy-day intensity creep in ${stats.easyCreepWeeks} of ${weeks.length} weeks`)
  }
  if (stats.thresholdWeeks >= 2) {
    signals.push(`drifts into the middle zones (threshold-heavy in ${stats.thresholdWeeks} weeks)`)
  }
  const fatigued = weeks.filter((w) => ['fatigued', 'overreaching'].includes(w.fatigue.status)).length
  if (fatigued >= 2) signals.push(`ends ${fatigued} of ${weeks.length} weeks fatigued; keep ramps conservative`)

  return { weeksReviewed: weeks.length, signals, stats }
}

/** Markdown block for the generator prompt; empty when there is nothing to say. */
export function describeReviewSignals(s: ReviewSignals | null | undefined): string {
  if (!s || !s.signals.length) return ''
  return [
    `## Recent adherence & response (last ${s.weeksReviewed} reviewed weeks)`,
    ...s.signals.map((x) => `- ${x}`),
    '- Shape the schedule around these habits (e.g. put key work on days that get done, keep easy days short), without lowering the overall training intent.',
  ].join('\n')
}
