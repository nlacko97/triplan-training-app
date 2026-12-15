import type { WorkoutSpec } from './spec'
import type { WorkoutSport } from './types'

/**
 * Keep a session title's "N×size" in step with its workout. The workout is the
 * source of truth (it is what reaches the watch), so when the title names a
 * set the workout repeats a different number of times ("3×8 min tempo" over a
 * 4× repeat of 8 min), the title's count is rewritten. Only a set whose size
 * matches exactly one repeat is touched; anything ambiguous is left alone.
 */

export type TitleSet = { index: number; text: string; reps: number; seconds: number | null; metres: number | null }

const SET_RE = /(?<![\d.,])(\d{1,2})\s*[×x]\s*(\d+(?:[.,]\d+)?)\s*(minutes|mins|min|sec|km|k|mtr|m|s|h|′|'|″|")?(?![a-z])/gi

/** "N×size" sets in a title, with the size in seconds or metres. Unitless sizes count as metres for swims and runs (≥ 25). */
export function titleSets(title: string, sport: WorkoutSport): TitleSet[] {
  const out: TitleSet[] = []
  for (const m of title.matchAll(SET_RE)) {
    const reps = Number(m[1])
    const size = Number(m[2]!.replace(',', '.'))
    const unit = (m[3] ?? '').toLowerCase()
    let seconds: number | null = null
    let metres: number | null = null
    if (['minutes', 'mins', 'min', '′', "'"].includes(unit)) seconds = size * 60
    else if (['sec', 's', '″', '"'].includes(unit)) seconds = size
    else if (unit === 'h') seconds = size * 3600
    else if (unit === 'km' || unit === 'k') metres = size * 1000
    else if (unit === 'mtr') metres = size
    // "8m" is minutes in workout shorthand; "400m" is metres.
    else if (unit === 'm') {
      if (size >= 25 && sport !== 'bike') metres = size
      else seconds = size * 60
    }
    else if (sport !== 'bike' && size >= 25) metres = size
    if (reps < 2 || (seconds === null && metres === null)) continue
    out.push({ index: m.index!, text: m[0], reps, seconds, metres })
  }
  return out
}

function sizeMatches(step: { seconds: number | null; metres: number | null }, set: TitleSet): boolean {
  if (set.seconds !== null && step.seconds) return Math.abs(step.seconds - set.seconds) <= Math.max(5, set.seconds * 0.02)
  if (set.metres !== null && step.metres) return Math.abs(step.metres - set.metres) <= set.metres * 0.01
  return false
}

export type TitleFix = { title: string; description: string | null; message: string } | null

/** The corrected title (and description, where it repeats the same set), or null when they already agree. */
export function alignTitleReps(title: string, description: string | null, spec: WorkoutSpec, sport: WorkoutSport): TitleFix {
  const repeats = spec.main.filter((m) => m.kind === 'repeat')
  if (!repeats.length) return null
  let next = title
  let desc = description
  const notes: string[] = []
  // Right to left, so earlier indexes stay valid after a rewrite.
  for (const set of titleSets(title, sport).reverse()) {
    const matching = repeats.filter((r) => r.steps.some((s) => sizeMatches(s, set)))
    if (matching.length !== 1) continue
    const reps = matching[0]!.reps
    if (reps === set.reps) continue
    const fixed = set.text.replace(/^\d{1,2}/, String(reps))
    next = next.slice(0, set.index) + fixed + next.slice(set.index + set.text.length)
    if (desc?.includes(set.text)) desc = desc.split(set.text).join(fixed)
    notes.push(`"${set.text.trim()}" → "${fixed.trim()}"`)
  }
  if (!notes.length) return null
  return { title: next, description: desc, message: `Title changed to match the workout: ${notes.join(', ')}.` }
}
