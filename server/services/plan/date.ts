/**
 * Tiny date helpers — we don't want a date-fns dep just for these. All work in
 * UTC because the schema stores plain `date` columns (no tz) and our DB-side
 * conversions assume UTC.
 */

export function parseISO(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`)
}

export function addDays(d: Date, days: number): Date {
  const out = new Date(d.getTime())
  out.setUTCDate(out.getUTCDate() + days)
  return out
}

export function differenceInCalendarDays(later: Date, earlier: Date): number {
  const MS_PER_DAY = 86_400_000
  return Math.round((later.getTime() - earlier.getTime()) / MS_PER_DAY)
}

export function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10)
}
