/**
 * Pool length for swim workouts sent to the watch.
 *
 * intervals.icu reads a `pool length: 50m` line (also `25y`, `50mtr`; any
 * case, anywhere in the text) into `workout_doc.options.pool_length` and
 * passes it on to Garmin. Without one it sends 25 m, and the watch then
 * locks the pool size for that workout, so a 50 m pool swimmer can't start
 * it. Checked against intervals' own parser on 2026-11-17: the line leaves
 * the steps untouched.
 */

export const POOL_LENGTH_RX = /^\s*pool length\s*:\s*(\d+(?:\.\d+)?\s*(?:mtr|m|y))\s*$/i

/** The pool length a workout text names, as intervals reads it (`50m`, `25y`), else null. */
export function poolLengthOf(text: string): string | null {
  for (const line of text.split(/\r?\n/)) {
    const m = POOL_LENGTH_RX.exec(line)
    if (m) return m[1]!.replace(/\s+/g, '')
  }
  return null
}

/** intervals' token for a pool measured in metres (FIT files store metres, so a 25 yd pool is 22.86 m). */
export function poolLengthToken(metres: number): string | null {
  if (!Number.isFinite(metres) || metres < 15 || metres > 150) return null
  for (const yd of [25, 50]) {
    if (Math.abs(metres - yd * 0.9144) < 0.1) return `${yd}y`
  }
  return `${Math.round(metres * 100) / 100}m`
}

/**
 * The pool the athlete usually swims in: the most common length among the
 * given recent pool swims (newest first; ties go to the newest). Null when
 * there are none.
 */
export function usualPoolLength(recentLengthsM: (number | null | undefined)[]): number | null {
  const counts = new Map<number, { n: number; first: number }>()
  recentLengthsM.forEach((v, i) => {
    if (typeof v !== 'number' || !poolLengthToken(v)) return
    const k = Math.round(v * 100) / 100
    const c = counts.get(k)
    if (c) c.n++
    else counts.set(k, { n: 1, first: i })
  })
  let best: { len: number; n: number; first: number } | null = null
  for (const [len, c] of counts) {
    if (!best || c.n > best.n || (c.n === best.n && c.first < best.first)) best = { len, ...c }
  }
  return best?.len ?? null
}

/**
 * Put a pool length line at the top of a swim workout's text, unless the text
 * already names one (the athlete's own line wins). The blank line keeps it
 * out of a following repeat's header text.
 */
export function withPoolLength(text: string, metres: number | null): string {
  if (metres === null || poolLengthOf(text)) return text
  const token = poolLengthToken(metres)
  return token ? `pool length: ${token}\n\n${text}` : text
}
