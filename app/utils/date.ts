/**
 * Local-calendar date helpers.
 *
 * `new Date().toISOString().slice(0, 10)` yields the *UTC* date, which in
 * Romania (UTC+2/+3) is still "yesterday" between 00:00 and 03:00 local time.
 * Anything that means "today for the athlete" must use the browser's local
 * calendar instead. Pure date arithmetic on `YYYY-MM-DDT00:00:00Z` values is
 * fine to keep in UTC — only "now"-derived dates need these helpers.
 */

const pad = (n: number) => String(n).padStart(2, '0')

/** `YYYY-MM-DD` of the given Date in the browser's local timezone. */
export function localIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Today's local calendar date as `YYYY-MM-DD`. */
export function localTodayIso(): string {
  return localIsoDate(new Date())
}
