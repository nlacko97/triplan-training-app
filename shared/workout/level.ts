import type { ResolvedStep } from './resolve'

/**
 * How hard one resolved workout step is, from its target as a fraction of
 * threshold. One definition for `checkWorkout` (hard / moderate main-set time)
 * and the plan rules (`shared/planRules.ts`, hard-day stacking).
 */
export type StepLevel = 'hard' | 'moderate' | 'easy'

/** Hard / moderate thresholds as a fraction of threshold, by the step's primary target. */
export const HARD_FRACTION = { power: 0.88, hr: 0.95, pace: 0.95 } as const
export const MODERATE_FRACTION = { power: 0.76, hr: 0.88, pace: 0.88 } as const

/**
 * Heart rate is a target only on steps at least this long. It lags a change of
 * effort by 1–2 min, and during short recoveries it stays high and climbs from
 * rep to rep even when breathing has recovered (Tocco et al. 2015, J Sports Sci
 * Med 14:466). So short reps are prescribed by pace or power, recoveries
 * between them by time or distance, and HR is only a guide there: `checkWorkout`
 * keeps HR targets off them and `judge` (./align) doesn't score them.
 */
export const HR_TARGET_MIN_SEC = 300

export function levelOfFraction(kind: keyof typeof HARD_FRACTION, f: number): StepLevel {
  if (f >= HARD_FRACTION[kind]) return 'hard'
  if (f >= MODERATE_FRACTION[kind]) return 'moderate'
  return 'easy'
}

/** Level of a resolved step; untargeted steps (and unresolvable ones) are easy. */
export function stepLevel(e: ResolvedStep): StepLevel {
  if (e.step.maxeffort) return 'hard'
  if (!e.intensity || !e.primary) return 'easy'
  return levelOfFraction(e.primary, Math.max(e.intensity.start, e.intensity.end))
}
