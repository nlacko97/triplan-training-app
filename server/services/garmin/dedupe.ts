/**
 * Same session recorded by two devices (watch bike leg + Edge ride, watch run +
 * phone app): both reach Garmin Connect, and counting both inflates CTL.
 * intervals.icu drops the copy; so do we. Pure — callers apply the result.
 *
 * Two activities are copies when they're the same load sport and overlap by at
 * least half of the shorter one. The keeper: has power, then has a file, then
 * the longer moving time, then a standalone activity over a multisport leg.
 */

export type DedupeCandidate = {
  gid: string
  sport: string
  startMs: number
  endMs: number
  movingSec: number
  hasPower: boolean
  hasFile: boolean
  isLeg: boolean
}

const MIN_OVERLAP = 0.5

function better(a: DedupeCandidate, b: DedupeCandidate): DedupeCandidate {
  if (a.hasPower !== b.hasPower) return a.hasPower ? a : b
  if (a.hasFile !== b.hasFile) return a.hasFile ? a : b
  if (Math.abs(a.movingSec - b.movingSec) > 60) return a.movingSec > b.movingSec ? a : b
  if (a.isLeg !== b.isLeg) return a.isLeg ? b : a
  return a.gid < b.gid ? a : b
}

/** gid → gid of the activity it duplicates. */
export function findDuplicates(items: DedupeCandidate[]): Map<string, string> {
  const sorted = [...items].filter((i) => Number.isFinite(i.startMs) && i.endMs > i.startMs).sort((a, b) => a.startMs - b.startMs)
  const dupOf = new Map<string, string>()
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i]!
    if (dupOf.has(a.gid)) continue
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j]!
      if (b.startMs >= a.endMs) break
      if (dupOf.has(b.gid) || a.sport !== b.sport) continue
      const overlap = Math.min(a.endMs, b.endMs) - Math.max(a.startMs, b.startMs)
      const shorter = Math.min(a.endMs - a.startMs, b.endMs - b.startMs)
      if (overlap / shorter < MIN_OVERLAP) continue
      const keep = better(a, b)
      const drop = keep === a ? b : a
      dupOf.set(drop.gid, keep.gid)
      if (drop === a) break
    }
  }
  return dupOf
}
