/**
 * Single source of truth for sport colours, labels and icons in the UI.
 *
 * Colours are CSS custom properties (see assets/css/main.css) so they follow
 * the light/dark theme. Use them anywhere a CSS colour is accepted: inline
 * `:style`, SVG `fill`/`stroke`/`stop-color`. Need transparency? Use
 * `sportTint(type, alpha)` instead of appending hex alpha digits.
 *
 * Covers both activity sports (`SportType`) and plan session types
 * (`PlanSessionType`: brick / rest / test).
 */
import type { SportType } from '~~/shared/types/activity'
import type { PlanSessionType } from '~~/shared/schemas/plan'

export type AnySport = SportType | PlanSessionType

const SPORT_KEYS = [
  'swim',
  'bike',
  'run',
  'strength',
  'brick',
  'rest',
  'test',
  'ski',
  'basketball',
  'climbing',
  'other',
] as const satisfies readonly AnySport[]

function isKnownSport(type: string): type is AnySport {
  return (SPORT_KEYS as readonly string[]).includes(type)
}

function key(type: string | null | undefined): AnySport {
  return type && isKnownSport(type) ? type : 'other'
}

/** Ready-to-use CSS colour per sport (`var(--sport-*)`). */
export const SPORT_COLOR = Object.fromEntries(
  SPORT_KEYS.map((k) => [k, `var(--sport-${k})`]),
) as Record<AnySport, string>

/** CSS colour for a sport, falling back to the neutral "other" tone. */
export function sportColor(type: string | null | undefined): string {
  return SPORT_COLOR[key(type)]
}

/** Translucent sport colour, e.g. `sportTint('run', 0.08)` for washes/borders. */
export function sportTint(type: string | null | undefined, alpha: number): string {
  return `rgb(var(--c-sport-${key(type)}) / ${alpha})`
}

export const SPORT_LABEL: Record<AnySport, string> = {
  swim: 'Swim',
  bike: 'Bike',
  run: 'Run',
  strength: 'Strength',
  brick: 'Brick',
  rest: 'Rest',
  test: 'Test',
  ski: 'Ski',
  basketball: 'Basketball',
  climbing: 'Climbing',
  other: 'Other',
}

export function sportLabel(type: string | null | undefined): string {
  if (type && isKnownSport(type)) return SPORT_LABEL[type]
  return type ? type.charAt(0).toUpperCase() + type.slice(1) : SPORT_LABEL.other
}

/** SVG path data for each sport, drawn on a 24×24 viewBox with a stroke. */
export const SPORT_ICON: Record<AnySport, string> = {
  swim: 'M2 12c2.5-2 4.5-2 6 0s3.5 2 6 0 3.5-2 6 0M2 17c2.5-2 4.5-2 6 0s3.5 2 6 0 3.5-2 6 0M16.5 5.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zm-2.5 2 3 2-3 2H7l5-4z',
  bike: 'M5 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm14 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM12 16l-2-5h6l-3-6M9 11l3 5',
  run: 'M13 4a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM7 21l2-5 3 2 2-6m2-3-3-2-1-4',
  strength: 'M6 4h2v16H6zm10 0h2v16h-2zM4 12h16M4 7h4m12 0h-4M4 17h4m12 0h-4',
  brick: 'M5 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM10 16l-1-4h5l-2-5M17 4a1.5 1.5 0 1 0 0-3M15 21l2-5 3 2',
  rest: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
  test: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 4v6l4 2',
  ski: 'M16 3.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zm-2 3-4 5 2 2 5-4M4 21h16',
  basketball: 'M12 2a10 10 0 1 0 0 20A10 10 0 0 0 12 2zM2 12h20M5.5 5A11 11 0 0 0 18.5 19M18.5 5A11 11 0 0 0 5.5 19',
  climbing: 'M13 3.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zm-1 3-2 4 3 2 3-3m-4 1-2 5 2 2 2-3M19 5h-3M19 10h-3M19 15h-3',
  other: 'M13 2L4 13h7l-1 9 9-10h-7z',
}

export function sportIcon(type: string | null | undefined): string {
  return SPORT_ICON[key(type)]
}

/** Hero gradient utility class (defined in main.css) per sport. */
export function sportGradientClass(type: string | null | undefined): string {
  switch (type) {
    case 'swim':
      return 'grad-swim'
    case 'bike':
      return 'grad-bike'
    case 'run':
      return 'grad-run'
    case 'strength':
      return 'grad-strength'
    default:
      return 'grad-ink'
  }
}

/** Activity sports in triathlon-first display order. */
export const SPORT_ORDER: SportType[] = [
  'swim',
  'bike',
  'run',
  'strength',
  'ski',
  'basketball',
  'climbing',
  'other',
]
