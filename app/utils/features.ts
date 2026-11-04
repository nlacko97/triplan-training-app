import type { EvidenceStrength, FeatureCategory, FeatureStatus } from '~~/shared/schemas/features'

/**
 * Feature wall presentation helpers. Colours come from the CSS-variable tokens
 * (never hex), so dark mode follows. Category hues borrow the sport and zone
 * tokens purely as distinct fills (dots, borders, tints); label text stays ink.
 */
const CATEGORY_VAR: Record<FeatureCategory, string> = {
  coaching: '--c-accent',
  social: '--c-sport-swim',
  insights: '--c-sport-climbing',
  data: '--c-sport-strength',
  racing: '--c-sport-brick',
  health: '--c-positive',
  ui: '--c-zone-6',
  engagement: '--c-zone-3',
}

export function categoryColor(c: FeatureCategory): string {
  return `rgb(var(${CATEGORY_VAR[c]}))`
}
export function categoryTint(c: FeatureCategory, alpha = 0.1): string {
  return `rgb(var(${CATEGORY_VAR[c]}) / ${alpha})`
}

type ChipTone = 'accent' | 'ink' | 'positive' | 'warn' | 'mute'

export const STATUS_TONE: Record<FeatureStatus, ChipTone> = {
  idea: 'mute',
  researching: 'warn',
  planned: 'accent',
  building: 'ink',
  shipped: 'positive',
  parked: 'mute',
}

export const STRENGTH_TONE: Record<EvidenceStrength, ChipTone> = {
  strong: 'positive',
  mixed: 'warn',
  weak: 'mute',
  commercial: 'mute',
  platform: 'ink',
}

/** "just now", "5 min ago", "3 d ago", else "12 Oct". */
export function timeAgo(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000))
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} d ago`
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}
