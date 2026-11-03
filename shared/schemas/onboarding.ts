import type { AthleteProfileInput } from './profile'
import type { AthleteMetricsInput } from './metrics'
import type { ZoneBand } from './zones'

/**
 * Snapshot of the user's onboarding progress, surfaced via
 * GET /api/onboarding/state. The wizard uses this to decide which steps still
 * need attention; settings pages reuse the same data.
 */
export type OnboardingState = {
  completedAt: string | null
  profile: {
    saved: boolean
    data: AthleteProfileInput
  }
  metrics: {
    saved: boolean
    data: AthleteMetricsInput
    zones: {
      power: ZoneBand[] | null
      pace: ZoneBand[] | null
      hr: ZoneBand[] | null
    }
  }
  races: {
    count: number
  }
  /** Connected data sources (Garmin direct and/or intervals.icu). */
  sources: {
    garmin: boolean
    intervals: boolean
  }
}
