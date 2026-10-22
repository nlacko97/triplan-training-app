/** Workout-builder display helpers (zone colours, path keys). */

/** CSS colour for a 1-based training zone; untargeted steps use the line tone. */
export function zoneColor(zone: number | null | undefined): string {
  if (!zone || zone < 1) return 'var(--line)'
  return `var(--zone-${Math.min(7, zone)})`
}

/** Translucent zone colour for washes. */
export function zoneTint(zone: number | null | undefined, alpha: number): string {
  if (!zone || zone < 1) return `rgb(var(--c-line) / ${alpha})`
  return `rgb(var(--c-zone-${Math.min(7, zone)}) / ${alpha})`
}

export const pathKey = (path: number[]) => path.join('.')
