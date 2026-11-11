/**
 * Consent for AI processing of Garmin data.
 *
 * Garmin's Connect Developer Program Agreement (FRM-0952 Rev. B, §15.10) lets us
 * send Garmin data to AI systems only after each athlete explicitly agrees, and
 * they must be able to withdraw easily. This file is the one definition the
 * server gate, the Settings switch and the privacy page share.
 * See docs/plans/production-architecture.md §3.6.
 */

/** Bump when what the AI does with Garmin data changes; athletes are then asked again. */
export const GARMIN_AI_CONSENT_VERSION = '2026-11-11'

export const GARMIN_AI_CONSENT_LABEL = 'Let the AI coach read my Garmin data'

export const GARMIN_AI_CONSENT_DETAIL =
  'The coach, session debriefs, week drafts and your Season Wrapped story send the Garmin data each answer needs to OpenAI. It is not used to train AI models. You can turn this off at any time.'

/** `data.code` on the 403 an AI feature returns when it may not read the athlete's data. */
export const AI_CONSENT_REQUIRED_CODE = 'garmin_ai_consent'

export const AI_CONSENT_REQUIRED_MESSAGE =
  'The AI coach is off because you haven’t allowed it to read your Garmin data. Turn it on in Settings → Integrations → Garmin.'

export type AiDataPolicy = {
  /** The athlete has data from Garmin direct (connected now, connected before, or an imported export). */
  hasGarminData: boolean
  /** An active consent for the current version. */
  garminConsent: boolean
  /** AI may read Garmin-sourced rows. */
  useGarminData: boolean
  /** Garmin is the athlete's main source (no intervals.icu), so without it there is nothing to coach from. */
  garminPrimary: boolean
  /** AI features may run at all. False only for Garmin-primary athletes without consent. */
  aiAvailable: boolean
}

export function aiDataPolicy(input: { hasGarminData: boolean; garminConsent: boolean; intervalsPrimary: boolean }): AiDataPolicy {
  const useGarminData = !input.hasGarminData || input.garminConsent
  const garminPrimary = input.hasGarminData && !input.intervalsPrimary
  return {
    hasGarminData: input.hasGarminData,
    garminConsent: input.garminConsent,
    useGarminData,
    garminPrimary,
    aiAvailable: useGarminData || !garminPrimary,
  }
}

export type ApiAiConsent = {
  garmin: {
    /** Show the switch: the athlete has Garmin data. */
    required: boolean
    granted: boolean
    grantedAt: string | null
    version: string
  }
  aiAvailable: boolean
}
