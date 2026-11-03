/**
 * Timezone-aware calendar-date helpers. Server clocks run in UTC, but an
 * athlete in UTC+3 who trains at 01:00 lives on a different "today" than
 * `new Date().toISOString().slice(0, 10)`. These resolve dates in the
 * athlete's IANA zone (`loadAthleteTimezone` in athlete-tz.ts) and fall back to UTC
 * when the zone is missing or invalid.
 */

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

/** YYYY-MM-DD of `at` (default: now) as seen in `tz`. */
export function localDateIso(at: Date, tz?: string | null): string {
  const zone = tz && isValidTimeZone(tz) ? tz : 'UTC'
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at)
}

/** Today's YYYY-MM-DD in the athlete's timezone (UTC when unknown). */
export function localTodayIso(tz?: string | null): string {
  return localDateIso(new Date(), tz)
}

/** Pure calendar arithmetic on a YYYY-MM-DD string (no timezone involved). */
export function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}
