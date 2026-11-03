import type { IntervalsIcuCredentials } from '../sync/intervalsIcu'
import {
  getActivityHrStreams,
  getActivityIntervals,
  getAthletePaceCurve,
  getAthletePowerCurve,
  type HrStreams,
  type PaceCurve,
  type PowerCurve,
  type RawInterval,
} from './intervalsCurves'

/**
 * Where the threshold estimators read curves, laps and streams from:
 * intervals.icu (below), or the athlete's own Garmin files for Garmin-only
 * athletes (./garminSource.ts). Same shapes either way.
 */
export type ThresholdSource = {
  kind: 'intervals' | 'garmin'
  /** Best power per duration over the last `days` days. */
  powerCurve(days: number): Promise<PowerCurve | null>
  /** Best time per distance over the last `days` days. */
  paceCurve(type: 'Run' | 'Swim', days: number): Promise<PaceCurve | null>
  /** One activity's intervals / reps (WORK, RECOVERY …); [] when none. */
  intervals(externalId: string): Promise<RawInterval[]>
  /** Time / HR / velocity streams for one activity (null when no HR). */
  hrStreams(externalId: string): Promise<HrStreams | null>
}

export function intervalsSource(creds: IntervalsIcuCredentials): ThresholdSource {
  return {
    kind: 'intervals',
    powerCurve: (days) => getAthletePowerCurve(creds, days),
    paceCurve: (type, days) => getAthletePaceCurve(creds, type, days),
    intervals: (id) => getActivityIntervals(creds, id),
    hrStreams: (id) => getActivityHrStreams(creds, id),
  }
}
