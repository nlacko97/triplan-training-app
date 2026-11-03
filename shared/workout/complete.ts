import { parseWorkout } from './parse'
import { describeTarget } from './resolve'
import type { SportSettings, TargetSpec, WorkoutSport } from './types'

/**
 * Autocomplete for the builder editor. Given the current line and caret
 * column, returns the word being typed (`from`..caret) and suggestions to
 * replace it with. Target suggestions carry the athlete's own numbers.
 */

export type Completion = {
  /** Text that replaces the word being typed. */
  insert: string
  /** Shown in the menu. */
  label: string
  detail?: string
}

export type CompletionResult = { from: number; items: Completion[] }

export type CompleteContext = {
  sport: WorkoutSport
  settings?: SportSettings | null
  zoneCounts?: { power: number; hr: number; pace: number }
}

const KEYWORDS: Array<{ word: string; detail: string; sports?: WorkoutSport[]; stepOnly?: boolean }> = [
  { word: 'ramp', detail: 'Ramp between the two ends of the next target', stepOnly: true },
  { word: 'freeride', detail: 'ERG off for this step', sports: ['bike'], stepOnly: true },
  { word: 'maxeffort', detail: 'All-out, no target', stepOnly: true },
  { word: 'press lap', detail: 'Step ends when you press lap', stepOnly: true },
  { word: 'intensity=recovery', detail: 'Mark as recovery', stepOnly: true },
  { word: 'intensity=active', detail: 'Mark as work', stepOnly: true },
]

const MAX = 8

export function complete(line: string, caret: number, ctx: CompleteContext): CompletionResult | null {
  const before = line.slice(0, caret)
  const m = /(\S+)$/.exec(before)
  const word = m ? m[1]! : ''
  const from = caret - word.length
  const isStep = /^\s{0,3}(?:[-*+]|\d+\.\s)/.test(line)
  const s = ctx.settings ?? {}
  const counts = ctx.zoneCounts ?? { power: 7, hr: 7, pace: 7 }
  // Swims use the run vocabulary: pace and HR need their suffix.
  const run = ctx.sport !== 'bike'
  const items: Completion[] = []
  const desc = (kind: 'power' | 'hr' | 'pace', spec: TargetSpec) => describeTarget(kind, spec, s)

  if (!word) return null
  // The bullet itself.
  if (word === '-' && before.trim() === '-') return null

  // A number: duration, distance, percent, watts, repeat count, cadence.
  let mm: RegExpExecArray | null
  if ((mm = /^(\d+)$/.exec(word))) {
    const n = Number(mm[1])
    // Only the first duration/distance counts, so don't offer a second one.
    const hasLength =
      isStep &&
      parseWorkout(line.slice(0, from), { sport: ctx.sport }).lines[0]?.tokens.some(
        (t) => t.kind === 'duration' || t.kind === 'distance',
      )
    if (!isStep) {
      items.push({ insert: `${n}x`, label: `${n}x`, detail: `Repeat the steps below ${n} times` })
    } else {
      if (!hasLength) {
        items.push({ insert: `${n}m`, label: `${n}m`, detail: `${n} minutes` })
        items.push({ insert: `${n}s`, label: `${n}s`, detail: `${n} seconds` })
        if (n <= 60) items.push({ insert: `${n}km`, label: `${n}km`, detail: `${n} kilometres` })
        if (n >= 50) items.push({ insert: `${n}mtr`, label: `${n}mtr`, detail: `${n} metres` })
      }
      if (run) {
        items.push({ insert: `${n}% Pace`, label: `${n}% Pace`, detail: desc('pace', { units: '%pace', value: n }) })
        items.push({ insert: `${n}% LTHR`, label: `${n}% LTHR`, detail: desc('hr', { units: '%lthr', value: n }) })
      } else {
        items.push({ insert: `${n}%`, label: `${n}%`, detail: desc('power', { units: '%ftp', value: n }) })
        if (n >= 40) items.push({ insert: `${n}w`, label: `${n}w`, detail: desc('power', { units: 'w', value: n }) })
        if (n >= 50 && n <= 130) items.push({ insert: `${n}rpm`, label: `${n}rpm`, detail: 'Cadence target' })
      }
    }
    return { from, items: items.slice(0, MAX) }
  }

  // "80%" / "80-90%" → unit suffix.
  if ((mm = /^(\d+(?:\.\d+)?)(?:-(\d+(?:\.\d+)?))?%$/.exec(word))) {
    const a = Number(mm[1])
    const b = mm[2] !== undefined ? Number(mm[2]) : undefined
    const sp = (units: string): TargetSpec => (b === undefined ? { units, value: a } : { units, start: a, end: b })
    const opts: Array<[string, 'power' | 'hr' | 'pace', string]> = run
      ? [[' Pace', 'pace', '%pace'], [' LTHR', 'hr', '%lthr'], [' HR', 'hr', '%hr']]
      : [['', 'power', '%ftp'], [' LTHR', 'hr', '%lthr'], [' HR', 'hr', '%hr']]
    for (const [suffix, kind, units] of opts) {
      items.push({ insert: `${word}${suffix}`, label: `${word}${suffix}`, detail: desc(kind, sp(units)) })
    }
    if (!run) items.push({ insert: `${word} MMP 5m`, label: `${word} MMP 5m`, detail: '% of your 5-minute best power' })
    return { from, items }
  }

  // Zones: "Z", "Z2", "Z1-", "Z1-Z2".
  if ((mm = /^z(\d)?(?:-z?(\d)?)?$/i.exec(word))) {
    const a = mm[1] ? Number(mm[1]) : null
    const b = mm[2] ? Number(mm[2]) : null
    const ranged = word.includes('-')
    const kinds: Array<['power' | 'hr' | 'pace', string, string, number]> = run
      ? [['pace', ' Pace', 'pace_zone', counts.pace], ['hr', ' HR', 'hr_zone', counts.hr]]
      : [['power', '', 'power_zone', counts.power], ['hr', ' HR', 'hr_zone', counts.hr]]
    for (const [kind, suffix, units, count] of kinds) {
      const zs = a ? [a] : Array.from({ length: count }, (_, i) => i + 1)
      for (const z of zs) {
        if (z > count) continue
        if (ranged) {
          const ends = b ? [b] : Array.from({ length: count - z }, (_, i) => z + i + 1)
          for (const e of ends) {
            if (e <= z || e > count) continue
            const t = `Z${z}-Z${e}${suffix}`
            items.push({ insert: t, label: t, detail: desc(kind, { units, start: z, end: e }) })
          }
        } else {
          const t = `Z${z}${suffix}`
          items.push({ insert: t, label: t, detail: desc(kind, { units, value: z }) })
        }
      }
    }
    // With a zone number typed, also offer the common ranges up from it.
    if (a && !ranged) {
      const [kind, suffix, units, count] = kinds[0]!
      if (a < count) {
        const t = `Z${a}-Z${a + 1}${suffix}`
        items.push({ insert: t, label: t, detail: desc(kind, { units, start: a, end: a + 1 }) })
      }
    }
    return items.length ? { from, items: items.slice(0, MAX) } : null
  }

  // Pace "4:30" or "4:30-4:45".
  if ((mm = /^(\d{1,2}):(\d{2})(?:-(\d{1,2}):(\d{2}))?$/.exec(word))) {
    const secs = (x: string, y: string) => Number(x) * 60 + Number(y)
    const a = secs(mm[1]!, mm[2]!)
    const b = mm[3] ? secs(mm[3], mm[4]!) : undefined
    for (const unit of run ? ['km', 'mi'] : ['km']) {
      const units = `secs/${unit}`
      const spec: TargetSpec = b === undefined ? { units, value: a } : { units, start: a, end: b }
      items.push({ insert: `${word}/${unit} Pace`, label: `${word}/${unit} Pace`, detail: desc('pace', spec) })
    }
    return { from, items }
  }

  // Words: keywords and phase markers.
  if (/^[a-z=]{2,}$/i.test(word)) {
    const w = word.toLowerCase()
    for (const k of KEYWORDS) {
      if (k.sports && !k.sports.includes(ctx.sport)) continue
      if (k.stepOnly && !isStep) continue
      if (k.word.startsWith(w) && k.word !== w) items.push({ insert: k.word, label: k.word, detail: k.detail })
    }
    if (!isStep && before.trim() === word) {
      for (const p of ['Warmup', 'Cooldown']) {
        if (p.toLowerCase().startsWith(w) && p.toLowerCase() !== w) {
          items.push({ insert: p, label: p, detail: 'Marks the next step' })
        }
      }
    }
    return items.length ? { from, items } : null
  }

  return null
}
