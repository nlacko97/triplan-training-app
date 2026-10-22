/**
 * Readiness composable — thin re-export of the shared model in
 * `shared/readiness.ts` so the dashboard, Health page and the server-side
 * insights builder all read the same number with the same calibration.
 *
 * - `computeReadiness(entries)` → number | null (backward compatible).
 * - `computeReadinessDetail(entries, { today })` → { score, asOfDate, isStale,
 *   components } — HRV/RHR 7-day rolling mean vs 60-day baseline (mean ± SD),
 *   plus sleep. Prefer this for anything that presents "today's" readiness so
 *   a stale (yesterday's) entry can be flagged.
 */
export {
  computeReadiness,
  computeReadinessDetail,
  readinessHistory,
  readinessState,
  READINESS_BASELINE_DAYS,
  READINESS_ROLLING_DAYS,
  READINESS_HISTORY_DAYS,
  READINESS_NORMAL_BAND_SD,
} from '~~/shared/readiness'
export type {
  ReadinessInput,
  ReadinessDetail,
  ReadinessState,
  MetricComponent,
  MetricStatus,
  SleepComponent,
} from '~~/shared/readiness'
