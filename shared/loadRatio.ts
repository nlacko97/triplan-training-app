/**
 * "This week vs your usual week": the one calculation behind the Fitness
 * page's load dial, its ratio history and the coach's get_fitness tool.
 *
 *   ratio = ATL ÷ CTL      (fatigue, a 7-day weighted average, over fitness, a
 *                           42-day one: the same two numbers as the
 *                           Fitness vs fatigue chart, so they always agree)
 *
 * In weekly units: ATL × 7 ≈ what a week at your recent pace adds up to, and
 * CTL × 7 ≈ your usual week. The exponentially weighted version is preferred
 * over a plain 7-day ÷ 28-day sum (Williams 2017, Murray 2017).
 *
 * The cut-offs (0.8 / 1.3 / 1.5) are a popular rule of thumb from team-sport
 * research. They are NOT a validated injury-risk line (Impellizzeri 2020), so
 * every label here describes the size of the change, never "risk".
 */

export const RATIO_LIGHTER = 0.8
export const RATIO_JUMP = 1.3
export const RATIO_BIG_JUMP = 1.5
/** Below this CTL the ratio is mostly noise (a new or returning athlete). */
export const RATIO_MIN_CTL = 10

export type RatioZone = 'lighter' | 'usual' | 'jump' | 'big_jump' | 'unknown'

export const RATIO_ZONE_LABEL: Record<Exclude<RatioZone, 'unknown'>, string> = {
  lighter: 'Lighter than usual',
  usual: 'Usual',
  jump: 'Big jump',
  big_jump: 'Very big jump',
}

/** Theme token per zone (main.css). Colour never carries the meaning alone: the label does. */
export const RATIO_ZONE_TONE: Record<Exclude<RatioZone, 'unknown'>, 'mute' | 'positive' | 'warn' | 'danger'> = {
  lighter: 'mute',
  usual: 'positive',
  jump: 'warn',
  big_jump: 'danger',
}

/** ATL ÷ CTL rounded to 2 decimals, or null when CTL is too small to judge. */
export function loadRatio(atl: number | null | undefined, ctl: number | null | undefined): number | null {
  if (atl == null || ctl == null || !Number.isFinite(atl) || !Number.isFinite(ctl) || ctl < RATIO_MIN_CTL) return null
  return Math.round((atl / ctl) * 100) / 100
}

export function ratioZone(ratio: number | null | undefined): RatioZone {
  if (ratio == null || !Number.isFinite(ratio)) return 'unknown'
  if (ratio < RATIO_LIGHTER) return 'lighter'
  if (ratio <= RATIO_JUMP) return 'usual'
  if (ratio <= RATIO_BIG_JUMP) return 'jump'
  return 'big_jump'
}

/** Weekly-load units people recognise: ATL × 7 and CTL × 7, rounded. */
export function weeklyLoads(atl: number, ctl: number): { weekPace: number; usualWeek: number } {
  return { weekPace: Math.round(atl * 7), usualWeek: Math.round(ctl * 7) }
}

/** "12% more than" / "8% less than" / "about the same as" (the size of the change). */
export function ratioChange(ratio: number): string {
  const pct = Math.abs(Math.round((ratio - 1) * 100))
  if (ratio >= 1.03) return `${pct}% more than`
  if (ratio <= 0.97) return `${pct}% less than`
  return 'about the same as'
}

/** The practical line under the size of the change. No injury-risk claims. */
export function ratioAdvice(zone: RatioZone): string {
  switch (zone) {
    case 'lighter':
      return 'Fine for a rest or taper week. If it was not meant to be, there is room to do more.'
    case 'usual':
      return 'A load your body is used to: where fitness builds steadily.'
    case 'jump':
      return 'A step up. Fine for a race week or a planned overload; several weeks like this in a row is when people get ill or flat.'
    case 'big_jump':
      return 'A very big jump. Fine for a race or a planned camp, but not for long: back off or add an easy day soon.'
    default:
      return 'Not enough recent training to judge yet.'
  }
}

export function ratioSentence(ratio: number | null): string {
  if (ratio == null) return ratioAdvice('unknown')
  return `Your recent weekly pace is ${ratioChange(ratio)} your usual week. ${ratioAdvice(ratioZone(ratio))}`
}

/** Short coach-tool flag for a ratio: same zones, same words as the dial. */
export function ratioFlag(ratio: number): string {
  const z = ratioZone(ratio)
  if (z === 'unknown') return 'unknown'
  const range = z === 'lighter' ? 'below 0.8' : z === 'usual' ? '0.8-1.3' : z === 'jump' ? '1.3-1.5' : 'above 1.5'
  return `${RATIO_ZONE_LABEL[z].toLowerCase()} (${range})`
}
