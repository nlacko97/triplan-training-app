/**
 * Shared state + pure helpers for the ⌘K command palette (<UiCommandPalette>).
 * Kept framework-light so the matcher can be unit-tested without mounting.
 */
import { useState } from '#imports'

/** Global open/closed flag — any trigger (rail button, More sheet, ⌘K) flips it. */
export function useCommandPalette() {
  const open = useState<boolean>('command-palette-open', () => false)
  return {
    open,
    show: () => (open.value = true),
    hide: () => (open.value = false),
    toggle: () => (open.value = !open.value),
  }
}

export type MatchResult = { score: number; indices: number[] }

/**
 * Subsequence fuzzy matcher. Every query character must appear in order in
 * `text` (case-insensitive). Scores reward contiguous runs, word-start hits and
 * an early first hit; returns null when there's no match. Empty query matches
 * everything with score 0.
 */
export function fuzzyMatch(query: string, text: string): MatchResult | null {
  const q = query.trim().toLowerCase()
  if (!q) return { score: 0, indices: [] }
  const t = text.toLowerCase()

  // Fast path: a plain substring is always the best possible match.
  const sub = t.indexOf(q)
  if (sub !== -1) {
    const atWord = sub === 0 || /[\s\-_/·:]/.test(t[sub - 1]!)
    return {
      score: 1000 + q.length * 10 + (atWord ? 200 : 0) - sub,
      indices: Array.from({ length: q.length }, (_, i) => sub + i),
    }
  }

  const indices: number[] = []
  let score = 0
  let ti = 0
  let prev = -2
  for (const ch of q) {
    if (ch === ' ') continue
    const found = t.indexOf(ch, ti)
    if (found === -1) return null
    const wordStart = found === 0 || /[\s\-_/·:]/.test(t[found - 1]!)
    score += 10
    if (found === prev + 1) score += 15
    if (wordStart) score += 20
    indices.push(found)
    prev = found
    ti = found + 1
  }
  score -= indices[0] ?? 0
  return { score, indices }
}

/** Monday..Sunday (local) of the week containing `d`, as YYYY-MM-DD. */
export function weekBounds(d: Date = new Date()): { from: string; to: string } {
  const day = (d.getDay() + 6) % 7 // 0 = Monday
  const mon = new Date(d.getFullYear(), d.getMonth(), d.getDate() - day)
  const sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6)
  const iso = (x: Date) =>
    `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
  return { from: iso(mon), to: iso(sun) }
}
