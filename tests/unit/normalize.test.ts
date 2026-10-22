import { describe, expect, it } from 'vitest'
import {
  determineSport,
  normalizeActivity,
  normalizeWellness,
  normalizeSportKey,
  type SportType,
} from '../../server/services/sync/normalize'
import type { RawActivity } from '../../server/services/sync/intervalsIcu'
import { resolveWindowDays, FULL_WINDOW_DAYS } from '../../server/services/sync/sync'
import { addDaysIso, localDateIso } from '../../server/utils/date-tz'

const SYNCED = '2026-10-06T12:00:00.000Z'

function act(extra: Record<string, unknown> = {}): RawActivity {
  return { id: 'i1', type: 'Run', start_date_local: '2026-10-05T07:00:00', ...extra } as RawActivity
}

describe('determineSport', () => {
  // Every rawSport value seen in the DB, plus common Strava/Garmin spellings.
  const cases: [string, SportType][] = [
    ['Run', 'run'],
    ['TrailRun', 'run'],
    ['VirtualRun', 'run'],
    ['trail_run', 'run'],
    ['Treadmill Running', 'run'],
    ['Ride', 'bike'],
    ['VirtualRide', 'bike'],
    ['GravelRide', 'bike'],
    ['MountainBikeRide', 'bike'],
    ['EBikeRide', 'bike'],
    ['EMountainBikeRide', 'bike'],
    ['indoor_cycling', 'bike'],
    ['Swim', 'swim'],
    ['OpenWaterSwim', 'swim'],
    ['open_water_swimming', 'swim'],
    ['lap_swimming', 'swim'],
    ['WeightTraining', 'strength'],
    ['Workout', 'strength'],
    ['Crossfit', 'strength'],
    ['strength_training', 'strength'],
    ['RockClimbing', 'climbing'],
    ['Bouldering', 'climbing'],
    ['AlpineSki', 'ski'],
    ['BackcountrySki', 'ski'],
    ['NordicSki', 'ski'],
    ['Snowboard', 'ski'],
    ['Basketball', 'basketball'],
    // Not run: walking pace/HR would pollute run volume and pace trends.
    ['Walk', 'other'],
    ['Hike', 'other'],
    ['Yoga', 'other'],
    ['Rowing', 'other'],
    ['StairStepper', 'other'],
    ['Elliptical', 'other'],
    ['Transition', 'other'],
    ['Kayaking', 'other'],
    ['StandUpPaddling', 'other'],
    ['', 'other'],
  ]
  it.each(cases)('%s → %s', (type, expected) => {
    expect(determineSport({ type })).toBe(expected)
  })

  it('handles missing type', () => {
    expect(determineSport({})).toBe('other')
  })

  it('normalizes keys case/separator-insensitively', () => {
    expect(normalizeSportKey('Open_Water Swim')).toBe('openwaterswim')
    expect(normalizeSportKey('e-bike')).toBe('ebike')
  })
})

describe('normalizeActivity RPE', () => {
  it('prefers icu_rpe', () => {
    const a = normalizeActivity(act({ icu_rpe: 7, perceived_exertion: 5, session_rpe: 420 }), SYNCED)
    expect(a.perceivedExertion).toBe(7)
    expect(a.sessionRpe).toBe(420)
  })

  it('falls back to perceived_exertion only when in 1–10', () => {
    expect(normalizeActivity(act({ perceived_exertion: 6 }), SYNCED).perceivedExertion).toBe(6)
    expect(normalizeActivity(act({ perceived_exertion: 179 }), SYNCED).perceivedExertion).toBeNull()
    expect(normalizeActivity(act({ perceived_exertion: 0 }), SYNCED).perceivedExertion).toBeNull()
  })

  it('never reads session_rpe as RPE', () => {
    const a = normalizeActivity(act({ session_rpe: 332 }), SYNCED)
    expect(a.perceivedExertion).toBeNull()
    expect(a.sessionRpe).toBe(332)
  })

  it('rejects out-of-range icu_rpe and falls through', () => {
    expect(normalizeActivity(act({ icu_rpe: 50, perceived_exertion: 4 }), SYNCED).perceivedExertion).toBe(4)
  })
})

describe('normalizeActivity extended metrics', () => {
  it('keeps threshold, quality and zone-time fields', () => {
    const a = normalizeActivity(
      act({
        type: 'Ride',
        icu_ftp: 237,
        icu_pm_ftp: 245,
        icu_w_prime: 18000,
        lthr: 168,
        decoupling: 3.4,
        icu_efficiency_factor: 1.52,
        polarization_index: 1.9,
        icu_hr_zone_times: [600, 1200, 300, 0, 0, 0, 0],
        icu_zone_times: [{ id: 'Z1', secs: 100 }, { id: 'Z2', secs: 2000 }, { id: 'SS', secs: 30 }, { bogus: 1 }],
        pace_zone_times: [],
      }),
      SYNCED,
    )
    expect(a.sport).toBe('bike')
    expect(a.ftpAtTime).toBe(237)
    expect(a.estimatedFtp).toBe(245)
    expect(a.wPrime).toBe(18000)
    expect(a.lthr).toBe(168)
    expect(a.decoupling).toBe(3.4)
    expect(a.efficiencyFactor).toBe(1.52)
    expect(a.polarizationIndex).toBe(1.9)
    expect(a.hrZoneTimesSec).toEqual([600, 1200, 300, 0, 0, 0, 0])
    expect(a.powerZoneTimesSec).toEqual([
      { id: 'Z1', secs: 100 },
      { id: 'Z2', secs: 2000 },
      { id: 'SS', secs: 30 },
    ])
    expect(a.paceZoneTimesSec).toBeNull()
  })

  it('defaults new fields to null when absent', () => {
    const a = normalizeActivity(act(), SYNCED)
    expect(a.estimatedFtp).toBeNull()
    expect(a.hrZoneTimesSec).toBeNull()
    expect(a.powerZoneTimesSec).toBeNull()
  })
})

describe('normalizeWellness', () => {
  const raw = {
    id: '2026-10-06',
    restingHR: 48,
    hrv: 90,
    hrvSDNN: 70,
    sleepSecs: 21240,
    sleepScore: 72,
    sleepQuality: 2,
    mood: 2,
    motivation: 3,
    ctl: 61.2,
    atl: 70.5,
    rampRate: 4.1,
    vo2max: 54,
    kcalConsumed: 2400,
    bodyFat: 14.5,
    weight: 74,
  }

  it('stores mood as a number', () => {
    const w = normalizeWellness(raw, SYNCED)!
    expect(w.mood).toBe(2)
    expect(w.motivation).toBe(3)
  })

  it('maps intervals.icu camelCase fields', () => {
    const w = normalizeWellness(raw, SYNCED)!
    expect(w.date).toBe('2026-10-06')
    expect(w.restingHr).toBe(48)
    expect(w.hrvRmssd).toBe(90)
    expect(w.hrvSdnn).toBe(70)
    expect(w.sleepDurationSec).toBe(21240)
    expect(w.sleepScore).toBe(72)
    expect(w.sleepQuality).toBe(2)
    expect(w.ctl).toBe(61.2)
    expect(w.atl).toBe(70.5)
    expect(w.rampRate).toBe(4.1)
    expect(w.vo2max).toBe(54)
    expect(w.kcalConsumed).toBe(2400)
    expect(w.bodyFatPct).toBe(14.5)
    expect(w.weightKg).toBe(74)
  })

  it('does not treat sleepQuality (1–4) as a sleep score', () => {
    const w = normalizeWellness({ id: '2026-10-06', sleepQuality: 3 }, SYNCED)!
    expect(w.sleepScore).toBeNull()
    expect(w.sleepQuality).toBe(3)
  })

  it('returns null without a date', () => {
    expect(normalizeWellness({ mood: 1 }, SYNCED)).toBeNull()
  })
})

describe('sync window', () => {
  const now = new Date('2026-10-06T18:00:00Z')
  it('full window on first sync or when forced', () => {
    expect(resolveWindowDays(null, now)).toBe(FULL_WINDOW_DAYS)
    expect(resolveWindowDays(new Date('2026-10-06T12:00:00Z'), now, { full: true })).toBe(FULL_WINDOW_DAYS)
  })
  it('incremental: lastSync − 7 days, min 14', () => {
    expect(resolveWindowDays(new Date('2026-10-06T12:00:00Z'), now)).toBe(14)
    expect(resolveWindowDays(new Date('2026-09-16T18:00:00Z'), now)).toBe(27)
  })
  it('explicit windowDays wins', () => {
    expect(resolveWindowDays(new Date('2026-10-06T12:00:00Z'), now, { windowDays: 365 })).toBe(365)
  })
})

describe('date-tz', () => {
  it('resolves the local calendar date in the athlete timezone', () => {
    const lateUtc = new Date('2026-10-06T22:30:00Z')
    expect(localDateIso(lateUtc, 'UTC')).toBe('2026-10-06')
    expect(localDateIso(lateUtc, 'Europe/Bucharest')).toBe('2026-10-07')
    expect(localDateIso(lateUtc, 'Not/AZone')).toBe('2026-10-06')
    expect(localDateIso(lateUtc, null)).toBe('2026-10-06')
  })
  it('adds days across month boundaries', () => {
    expect(addDaysIso('2026-10-06', -14)).toBe('2026-09-22')
    expect(addDaysIso('2026-12-31', 1)).toBe('2027-01-01')
  })
})

describe('normalizeActivity intensity', () => {
  it('converts intervals icu_intensity percentage to an IF fraction', () => {
    const a = normalizeActivity({ id: 'i1', type: 'Ride', icu_intensity: 67.09 } as never, '2026-10-07T00:00:00Z')
    expect(a.intensity).toBeCloseTo(0.671, 3)
  })
  it('drops non-positive intensity', () => {
    const a = normalizeActivity({ id: 'i2', type: 'Ride', icu_intensity: 0 } as never, '2026-10-07T00:00:00Z')
    expect(a.intensity).toBeNull()
  })
})

describe('normalizeActivity elevation', () => {
  const raw = { id: 'i9', type: 'Run', total_elevation_gain: 112, total_elevation_loss: 112 } as never
  it("prefers the watch's FIT ascent over intervals' estimate", () => {
    const a = normalizeActivity(raw, '2026-10-08T00:00:00Z', {
      status: 'ok', totalAscentM: 39, totalDescentM: 24, timerTimeSec: 3765, elapsedTimeSec: 4255,
    } as never)
    expect(a).toMatchObject({ elevationGainM: 39, elevationLossM: 24, elevationSource: 'device', elevationGainIntervalsM: 112 })
  })
  it('falls back to intervals when no device summary', () => {
    expect(normalizeActivity(raw, '2026-10-08T00:00:00Z', { status: 'unavailable' })).toMatchObject({
      elevationGainM: 112, elevationSource: 'intervals',
    })
  })
})
