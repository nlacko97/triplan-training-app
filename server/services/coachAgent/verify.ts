/**
 * Number check for coach replies: every pace, heart rate and wattage the
 * reply quotes must appear (within a small tolerance) somewhere in what the
 * model was given this turn: the athlete context, the conversation and the
 * tool outputs. Anything else is an invented or misread number; the agent
 * gives the model one round to correct it before the reply is final.
 *
 * Deliberately simple: it catches numbers that exist nowhere in the data, not
 * a real number quoted for the wrong thing. Sentences that say they hold a
 * target or an estimate are skipped, and the retry prompt tells the model to
 * label its own numbers that way.
 */

export type Claim = { text: string; kind: 'pace' | 'hr' | 'watts'; value: number }

const PACE_UNIT = String.raw`\s*(?:min\s*)?(?:\/|per\s+)\s*(?:km|100\s?m\b|100\b)`
const MSS = String.raw`(\d{1,2}):([0-5]\d)(?:\.\d)?`
const RANGE = String.raw`\s*(?:–|-|to)\s*`

const toSec = (m: string, s: string) => Number(m) * 60 + Number(s)

export function extractClaims(text: string): Claim[] {
  const out: Claim[] = []
  // Paces, single or ranges ("4:40–4:45/km": both ends are claims).
  const pace = new RegExp(`${MSS}(?:${RANGE}${MSS})?${PACE_UNIT}`, 'gi')
  for (const m of text.matchAll(pace)) {
    out.push({ text: m[0], kind: 'pace', value: toSec(m[1]!, m[2]!) })
    if (m[3]) out.push({ text: m[0], kind: 'pace', value: toSec(m[3], m[4]!) })
  }
  // Heart rate: "162 bpm", "HR 162", "HR of 162", "140-146 bpm".
  for (const m of text.matchAll(/\b(\d{2,3})(?:\s*(?:–|-|to)\s*(\d{2,3}))?\s*bpm\b/gi)) {
    out.push({ text: m[0], kind: 'hr', value: Number(m[1]) })
    if (m[2]) out.push({ text: m[0], kind: 'hr', value: Number(m[2]) })
  }
  for (const m of text.matchAll(/\bHR\s*(?:of\s*|~|≈|around\s*)?(\d{2,3})\b(?!\s*bpm)/g)) {
    out.push({ text: m[0], kind: 'hr', value: Number(m[1]) })
  }
  // Power: "243 W", "140–175 W" (not "W/kg"). Max-HR-ish and zone labels excluded by unit.
  for (const m of text.matchAll(/\b(\d{2,4})(?:\s*(?:–|-|to)\s*(\d{2,4}))?\s*W\b(?!\/)/g)) {
    out.push({ text: m[0], kind: 'watts', value: Number(m[1]) })
    if (m[2]) out.push({ text: m[0], kind: 'watts', value: Number(m[2]) })
  }
  return out
}

export type Evidence = { paces: number[]; numbers: number[] }

/** Every m:ss and every number in the evidence text (JSON or prose). */
export function collectEvidence(texts: string[]): Evidence {
  const paces = new Set<number>()
  const numbers = new Set<number>()
  for (const t of texts) {
    for (const m of t.matchAll(/(\d{1,2}):([0-5]\d)/g)) paces.add(toSec(m[1]!, m[2]!))
    for (const m of t.matchAll(/\d+(?:\.\d+)?/g)) numbers.add(Math.round(Number(m[0])))
  }
  return { paces: [...paces], numbers: [...numbers] }
}

const TOLERANCE: Record<Claim['kind'], number> = { pace: 1, hr: 1, watts: 2 }

/**
 * Sentences that announce a target or an estimate ("I'd aim for 2:06",
 * "roughly 225-249 W, an estimate") hold the coach's own numbers, not data.
 */
const OWN_NUMBERS = /\b(estimat\w*|target\w*|aim\w*|goal|prescri\w*|should|try to|cap\w*|start at|hold|keep (it|them|the)|plan(ned)? (at|for))\b/i

export function unsupportedClaims(answer: string, evidence: Evidence): Claim[] {
  const seen = new Set<string>()
  const data = answer
    .split(/(?<=[.!?])\s+|\n+/)
    .filter((s) => !OWN_NUMBERS.test(s))
    .join('\n')
  return extractClaims(data).filter((c) => {
    const pool = c.kind === 'pace' ? evidence.paces : evidence.numbers
    const ok = pool.some((v) => Math.abs(v - c.value) <= TOLERANCE[c.kind])
    const key = `${c.kind}:${c.value}`
    if (ok || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function verifyPrompt(bad: Claim[]): string {
  const list = bad.map((c) => `"${c.text}"`).join(', ')
  return (
    `Number check: ${list} in your draft do not match anything in the athlete context or the tool results of this turn. ` +
    'Check each one against the data (call a tool if you need to), then write the full answer again with corrected numbers. ' +
    'Rep paces and powers come from `reps`, not from km splits. If a number is your own target or calculation, keep it and ' +
    'say it is a target or an estimate. Do not mention this check.'
  )
}
