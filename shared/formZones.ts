/**
 * Form (TSB) zones: the one definition every surface uses (Fitness hero and
 * form band, activity Fitness impact card, plan widgets, coach tool and
 * prompt, Learn articles), so the words and the shading always agree.
 *   detrained     TSB ≥ +25  (fresh for so long you are losing fitness)
 *   fresh         +5 … +25
 *   neutral       −10 … +5
 *   productive    −30 … −10  (the overload that builds fitness)
 *   overreaching  < −30
 * The bands are a coaching rule of thumb (Joe Friel's, as used by
 * intervals.icu), not trial results; see content/learn/your-data/ctl-atl-tsb.md.
 */
export const TSB_FRESH = 5
export const TSB_DETRAINED = 25
export const TSB_PRODUCTIVE = -10
export const TSB_OVERREACHING = -30

export type FormZone = 'detrained' | 'fresh' | 'neutral' | 'productive' | 'overreaching'

export function formZone(tsb: number): FormZone {
  if (tsb < TSB_OVERREACHING) return 'overreaching'
  if (tsb < TSB_PRODUCTIVE) return 'productive'
  if (tsb < TSB_FRESH) return 'neutral'
  if (tsb < TSB_DETRAINED) return 'fresh'
  return 'detrained'
}

export const FORM_ZONE_LABEL: Record<FormZone, string> = {
  detrained: 'Detraining',
  fresh: 'Fresh',
  neutral: 'Neutral',
  productive: 'Productive',
  overreaching: 'Overreaching',
}

/** Theme tone per zone (token names from main.css). */
export const FORM_ZONE_TONE: Record<FormZone, 'positive' | 'ink' | 'warn' | 'danger' | 'mute'> = {
  detrained: 'mute',
  fresh: 'positive',
  neutral: 'ink',
  productive: 'warn',
  overreaching: 'danger',
}

/** One sentence per zone, for coach tools and the activity card. */
export const FORM_ZONE_MEANING: Record<FormZone, string> = {
  detrained: 'very fresh: fine before a race, but fitness slips if it lasts',
  fresh: 'fresh: rested and ready for quality or racing',
  neutral: 'neutral: steady training at a load your body is used to',
  productive: 'productive: the overload that builds fitness; protect sleep and fuelling',
  overreaching: 'overreaching: deep fatigue, an easier spell is due',
}
