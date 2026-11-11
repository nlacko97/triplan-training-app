import type { HighlightKind, ReactionKind } from '~~/shared/friends'

/**
 * Line icons for the friends UI (24×24 viewBox, stroke = currentColor,
 * width 2, round caps), the same drawing style as SPORT_ICON. No emoji:
 * they render differently per platform and look out of place here.
 */

/** `nod` is drawn by ReactionGlyph itself (it animates). */
export const REACTION_ICON: Record<Exclude<ReactionKind, 'nod'>, string> = {
  fire: 'M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.4-.5-2-1-3-1.1-2.1-.2-4.1 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.2.4-2.3 1-3a2.5 2.5 0 0 0 2.5 2.5z',
  quick: 'M13 2 3 14h9l-1 8 10-12h-9l1-8z',
  grit: 'm8 3 4 8 5-5 5 15H2L8 3z',
  flow: 'M2 7c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1M2 13c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1M2 19c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1',
}

export const HIGHLIGHT_ICON: Record<HighlightKind, string> = {
  // three linked rings: swim, bike, run
  tri: 'M6.5 14a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM12 14a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM17.5 14a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM6 18h12',
  longest: 'M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18M4 22h16M10 14.7V17c0 .6-.5 1-1 1.2C7.9 18.8 7 20.2 7 22M14 14.7V17c0 .6.5 1 1 1.2 1.1.6 2 2 2 3.8M18 2H6v7a6 6 0 0 0 12 0V2z',
  fastest: 'M10 2h4M12 14l3-3M12 22a8 8 0 1 0 0-16 8 8 0 0 0 0 16z',
  climb: 'M22 7l-8.5 8.5-5-5L2 17M16 7h6v6',
  brick: 'M5 18a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM9 15h4M13 15l3-7M17.5 5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM16 8l3 3-2 4M19 11h3',
  comeback: 'M3 12a9 9 0 1 0 9-9 9.8 9.8 0 0 0-6.7 2.7L3 8M3 3v5h5',
  streak: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM9 16l2 2 4-4',
  bigday: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4',
}

export const PIN_ICON = 'M20 10c0 5-5.5 10.2-7.4 11.8a1 1 0 0 1-1.2 0C9.5 20.2 4 15 4 10a8 8 0 0 1 16 0zM12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'
