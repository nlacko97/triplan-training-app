import type { ThresholdKey, ThresholdSeries, ThresholdStep } from '~~/shared/progress'
import type { ThresholdValues } from '../../db/schema/athlete'

/**
 * Threshold history as step lines (FTP, run threshold pace, CSS, run LTHR).
 * Pure.
 *
 * Source per key, first that has any value:
 *   1. athlete_threshold_history (what the load engine uses), plus today's
 *      athlete_metrics value when it differs from the last step;
 *   2. the thresholds intervals.icu stamped on each activity (`icu_ftp`,
 *      `threshold_pace` in m/s, `lthr`): athletes whose history table was
 *      never seeded still get a line;
 *   3. the current metrics alone (one step: "only one value so far").
 * Consecutive equal values collapse into one step.
 */

export type ActivityThresholdStamp = {
  date: string
  sport: string
  ftp: number | null
  /** intervals `threshold_pace`, m/s. */
  thresholdPaceMs: number | null
  lthr: number | null
}

export type CurrentMetrics = {
  ftpWatts: number | null
  thresholdPacePerKmSeconds: number | null
  cssSecondsPer100m: number | null
  lthrRun: number | null
  /** Test dates from athlete_metrics: when the current value is newer than the last step, it starts here, not today. */
  ftpTestDate?: string | null
  cssTestDate?: string | null
}

const pick: Record<ThresholdKey, (v: ThresholdValues) => number | null | undefined> = {
  ftp: (v) => v.ftpWatts,
  runPace: (v) => v.runThresholdSecPerKm,
  css: (v) => v.swimCssSecPer100m,
  lthrRun: (v) => v.lthr?.run ?? null,
}

function collapse(steps: ThresholdStep[]): ThresholdStep[] {
  const out: ThresholdStep[] = []
  for (const s of [...steps].sort((a, b) => a.date.localeCompare(b.date))) {
    const prev = out[out.length - 1]
    if (prev && Math.abs(prev.value - s.value) < 0.5) continue
    if (prev && prev.date === s.date) out[out.length - 1] = s
    else out.push(s)
  }
  return out
}

function fromStamps(stamps: ActivityThresholdStamp[], key: ThresholdKey): ThresholdStep[] {
  const steps: ThresholdStep[] = []
  for (const a of stamps) {
    let v: number | null = null
    if (key === 'ftp' && a.sport === 'bike') v = a.ftp && a.ftp > 50 ? a.ftp : null
    if (key === 'runPace' && a.sport === 'run') v = a.thresholdPaceMs && a.thresholdPaceMs > 1.5 ? Math.round(1000 / a.thresholdPaceMs) : null
    if (key === 'css' && a.sport === 'swim') v = a.thresholdPaceMs && a.thresholdPaceMs > 0.4 ? Math.round(100 / a.thresholdPaceMs) : null
    if (key === 'lthrRun' && a.sport === 'run') v = a.lthr && a.lthr > 100 ? a.lthr : null
    if (v !== null) steps.push({ date: a.date, value: v, source: 'activity' })
  }
  return collapse(steps)
}

export function buildThresholdSeries(args: {
  history: Array<{ date: string; values: ThresholdValues; source: string }>
  stamps: ActivityThresholdStamp[]
  current: CurrentMetrics
  today: string
}): ThresholdSeries {
  const currentOf: Record<ThresholdKey, number | null> = {
    ftp: args.current.ftpWatts,
    runPace: args.current.thresholdPacePerKmSeconds,
    css: args.current.cssSecondsPer100m,
    lthrRun: args.current.lthrRun,
  }
  const out = {} as ThresholdSeries
  for (const key of ['ftp', 'runPace', 'css', 'lthrRun'] as const) {
    let steps = collapse(
      args.history
        .map((r) => ({ date: r.date, value: pick[key](r.values), source: r.source }))
        .filter((s): s is ThresholdStep => typeof s.value === 'number' && s.value > 0),
    )
    let stamped = false
    if (!steps.length) {
      steps = fromStamps(args.stamps, key)
      stamped = steps.length > 0
    }
    const now = currentOf[key]
    const last = steps[steps.length - 1]
    if (now && now > 0 && (!last || Math.abs(last.value - now) >= 0.5)) {
      const tested = key === 'ftp' ? args.current.ftpTestDate : key === 'css' ? args.current.cssTestDate : null
      const datedTest = tested && tested <= args.today && (!last || tested > last.date) ? tested : null
      // intervals' stamps and TriPlan's own value come from two systems: without
      // a test date to place the change, a "trend" between them is an artefact
      // (e.g. intervals' default CSS 2:00 vs the 2:20 set in TriPlan).
      if (stamped && !datedTest) steps = [{ date: args.today, value: now, source: 'metrics' }]
      else steps = collapse([...steps, { date: datedTest ?? args.today, value: now, source: 'metrics' }])
    }
    // A metrics snapshot row is dated when it was saved; the test it came from is the real date.
    const tested = key === 'ftp' ? args.current.ftpTestDate : key === 'css' ? args.current.cssTestDate : null
    const tail = steps[steps.length - 1]
    const before = steps[steps.length - 2]
    if (tail && tail.source === 'metrics' && tested && tested < tail.date && (!before || tested > before.date) && Math.abs(tail.value - (now ?? -1)) < 0.5) {
      steps = [...steps.slice(0, -1), { ...tail, date: tested }]
    }
    out[key] = steps
  }
  return out
}
