import zlib from 'node:zlib'
import FitParser from 'fit-file-parser'
import { IntervalsIcuApiError, type IntervalsIcuCredentials } from './intervalsIcu'

/**
 * Session totals from the activity's original FIT file — what Garmin Connect
 * shows. intervals.icu re-derives elevation from the altitude stream and on
 * flat runs integrates barometric noise (Strasbourg run: 112 m vs the watch's
 * 39 m over a 21 m altitude range), so the watch's own ascent is preferred.
 */
export const FIT_SUMMARY_VERSION = 2

/** Running dynamics for one lap (Garmin HRM-Pro / watch pod). Units: ms, %, mm, %, m. */
export type FitLapForm = {
  distanceM: number | null
  timerSec: number | null
  avgHr: number | null
  avgCadence: number | null // spm (both legs)
  avgPower: number | null
  groundContactMs: number | null
  groundContactBalancePct: number | null // left foot share
  verticalOscillationMm: number | null
  verticalRatioPct: number | null
  stepLengthM: number | null
}

/** One active pool length: time, stroke count and stroke type. */
export type FitSwimLength = { sec: number; strokes: number | null; stroke: string | null }

export type FitSummary =
  | {
      status: 'ok'
      version: number
      totalAscentM: number | null
      totalDescentM: number | null
      timerTimeSec: number | null
      elapsedTimeSec: number | null
      /** Garmin Firstbeat training effect, 0-5 (aerobic / anaerobic). */
      trainingEffectAerobic: number | null
      trainingEffectAnaerobic: number | null
      /** Garmin primary-benefit enum (1 recovery … 5 VO2max …). */
      primaryBenefit: number | null
      /** Garmin's proprietary peak training load. */
      trainingLoadPeak: number | null
      estSweatLossMl: number | null
      avgRespirationBpm: number | null
      maxRespirationBpm: number | null
      minRespirationBpm: number | null
      avgTempC: number | null
      maxTempC: number | null
      /** Run: session-average dynamics (also per lap below). */
      runForm: Omit<FitLapForm, 'distanceM' | 'timerSec' | 'avgHr' | 'avgCadence' | 'avgPower'> | null
      laps: FitLapForm[] | null
      swim: { poolLengthM: number | null; lengths: FitSwimLength[] } | null
    }
  | { status: 'unavailable'; version?: number }

/** True when the stored summary was produced by the current parser. */
export function isCurrentFitSummary(f: FitSummary | null | undefined): boolean {
  return !!f && (f.version ?? 1) >= FIT_SUMMARY_VERSION
}

const BASE_URL = 'https://intervals.icu/api/v1'

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

/** Pure: parse a (possibly gzipped) FIT buffer into a summary. */
export async function parseFitSummary(input: Buffer): Promise<FitSummary> {
  const unzipped = input[0] === 0x1f && input[1] === 0x8b ? zlib.gunzipSync(input) : input
  // The parser wants a Buffer backed by a plain ArrayBuffer.
  const buf = Buffer.from(new Uint8Array(unzipped))
  const data = await new Promise<Record<string, unknown>>((resolve, reject) => {
    new FitParser({ force: true, mode: 'list', lengthUnit: 'm', elapsedRecordField: false }).parse(
      buf,
      (err, d) => (err || !d ? reject(new Error(err ?? 'empty FIT')) : resolve(d as unknown as Record<string, unknown>)),
    )
  })
  const sessions = Array.isArray(data.sessions) ? (data.sessions as Record<string, unknown>[]) : []
  if (!sessions.length) return { status: 'unavailable', version: FIT_SUMMARY_VERSION }
  // Multisport files carry one session per leg; totals are summed.
  const sum = (k: string) => {
    const vals = sessions.map((s) => num(s[k])).filter((v): v is number => v !== null)
    return vals.length ? vals.reduce((a, b) => a + b, 0) : null
  }
  // Single-valued extras come from the longest session.
  const main = [...sessions].sort((a, b) => (num(b.total_timer_time) ?? 0) - (num(a.total_timer_time) ?? 0))[0]!
  const r1 = (v: number | null, d = 1) => (v === null ? null : Math.round(v * 10 ** d) / 10 ** d)
  const lapForm = (l: Record<string, unknown>): FitLapForm => {
    const stepMm = num(l.avg_step_length)
    const cad = num(l.avg_cadence)
    return {
      distanceM: num(l.total_distance),
      timerSec: num(l.total_timer_time),
      avgHr: num(l.avg_heart_rate),
      avgCadence: cad === null ? null : Math.round((cad + (num(l.avg_fractional_cadence) ?? 0)) * 2),
      avgPower: num(l.avg_power),
      groundContactMs: num(l.avg_stance_time),
      groundContactBalancePct: num(l.avg_stance_time_balance),
      verticalOscillationMm: num(l.avg_vertical_oscillation),
      verticalRatioPct: num(l.avg_vertical_ratio),
      stepLengthM: stepMm === null ? null : r1(stepMm / 1000, 3),
    }
  }
  const isRun = typeof main.sport === 'string' && main.sport.includes('run')
  const hasDyn = (l: FitLapForm) => l.groundContactMs !== null || l.verticalOscillationMm !== null
  const rawLaps = Array.isArray(data.laps) ? (data.laps as Record<string, unknown>[]) : []
  const laps = isRun ? rawLaps.map(lapForm).filter((l) => l.distanceM !== null) : []
  const sessionForm = isRun ? lapForm(main) : null
  const runForm =
    sessionForm && hasDyn(sessionForm)
      ? {
          groundContactMs: sessionForm.groundContactMs,
          groundContactBalancePct: sessionForm.groundContactBalancePct,
          verticalOscillationMm: sessionForm.verticalOscillationMm,
          verticalRatioPct: sessionForm.verticalRatioPct,
          stepLengthM: sessionForm.stepLengthM,
        }
      : null

  const rawLengths = Array.isArray(data.lengths) ? (data.lengths as Record<string, unknown>[]) : []
  const lengths: FitSwimLength[] = rawLengths
    .filter((l) => l.length_type === 'active' || l.length_type === undefined)
    .map((l) => ({
      sec: num(l.total_timer_time) ?? num(l.total_elapsed_time) ?? 0,
      strokes: num(l.total_strokes) ?? num(l.total_cycles),
      stroke: typeof l.swim_stroke === 'string' ? l.swim_stroke : null,
    }))
    .filter((l) => l.sec > 0)

  return {
    status: 'ok',
    version: FIT_SUMMARY_VERSION,
    totalAscentM: sum('total_ascent'),
    totalDescentM: sum('total_descent'),
    timerTimeSec: sum('total_timer_time'),
    elapsedTimeSec: sum('total_elapsed_time'),
    trainingEffectAerobic: num(main.total_training_effect),
    trainingEffectAnaerobic: num(main.total_anaerobic_training_effect),
    primaryBenefit: num(main.primary_benefit),
    trainingLoadPeak: num(main.training_load_peak),
    estSweatLossMl: sum('est_sweat_loss'),
    avgRespirationBpm: num(main.enhanced_avg_respiration_rate) ?? num(main.avg_respiration_rate),
    maxRespirationBpm: num(main.enhanced_max_respiration_rate) ?? num(main.max_respiration_rate),
    minRespirationBpm: num(main.enhanced_min_respiration_rate) ?? num(main.min_respiration_rate),
    avgTempC: num(main.avg_temperature),
    maxTempC: num(main.max_temperature),
    runForm,
    laps: runForm && laps.length ? laps : null,
    swim: lengths.length ? { poolLengthM: num(main.pool_length), lengths } : null,
  }
}

/** Download + parse one activity's original file. Non-FIT uploads → unavailable. */
export async function fetchFitSummary(creds: IntervalsIcuCredentials, externalId: string): Promise<FitSummary> {
  const token = Buffer.from(`API_KEY:${creds.apiKey}`).toString('base64')
  let res: Response
  try {
    res = await fetch(`${BASE_URL}/activity/${encodeURIComponent(externalId)}/file`, {
      headers: { Authorization: `Basic ${token}` },
      signal: AbortSignal.timeout(30_000),
    })
  } catch (err) {
    throw new IntervalsIcuApiError('Network error reaching intervals.icu', undefined, err)
  }
  if (res.status === 429) throw new IntervalsIcuApiError('intervals.icu rate limit exceeded', 429)
  if (!res.ok) return { status: 'unavailable', version: FIT_SUMMARY_VERSION }
  try {
    return await parseFitSummary(Buffer.from(await res.arrayBuffer()))
  } catch {
    return { status: 'unavailable', version: FIT_SUMMARY_VERSION }
  }
}
