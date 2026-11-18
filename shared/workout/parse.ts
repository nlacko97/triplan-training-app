import { formatDurationToken } from './edit'
import type {
  CadenceUnits,
  Diagnostic,
  QuickFix,
  DiagnosticSeverity,
  HrUnits,
  ParsedLine,
  ParseResult,
  PaceUnits,
  PowerUnits,
  TargetSpec,
  Token,
  TokenKind,
  WorkoutDoc,
  WorkoutSport,
  WorkoutStep,
} from './types'
import { POOL_LENGTH_RX } from './pool'

/**
 * Parser for intervals.icu's workout text syntax.
 *
 * intervals publishes no grammar, so every rule here was checked against their
 * own parser (create a library workout, read back `workout_doc`). The golden
 * corpus in tests/unit/fixtures/intervals-parse.json pins them down. Rules
 * that are easy to get wrong:
 *
 * - A step is a bullet line (`-`, `*`, `+` or `1.`, up to 3 leading spaces;
 *   a tab-indented line is ignored). A bullet without a duration or distance
 *   is dropped.
 * - Durations are whole-number `h`/`m`/`s` (or `'`/`"`) parts, optionally
 *   space separated. A bare number right after them is SECONDS: `1h30` is
 *   1:00:30, and `5m 140 bpm` is 7:20 with no target. `m` is minutes, never
 *   metres; metres are `mtr`. Decimals (`1.5m`), `min` and `sec` don't parse.
 * - Distances allow decimals and an optional space: `1.5km`, `400mtr`,
 *   `3 mi`, `100y`.
 * - Only the first duration/distance on a line counts. For targets, the last
 *   one of each kind (power / hr / pace / cadence) wins.
 * - The cue is the text before the first recognised token. Text after it is
 *   ignored.
 * - A bare `Z2` or `80%` is POWER, on every sport. Pace needs ` Pace`, and HR
 *   needs ` HR` or ` LTHR`, separated by a space (`75%HR` is ignored).
 *   Absolute pace needs ` Pace`; a bare `4:30/km` is ignored.
 * - A non-bullet line containing `Nx` (lowercase x) opens a repeat. It
 *   collects the bullet lines after it until the next blank line. A blank line
 *   straight after the header leaves the repeat empty, so it disappears.
 *   Nested repeats don't exist: an inner `Nx` line is ignored.
 * - A non-bullet line starting with `warmup`/`cooldown` flags the NEXT line,
 *   and only that one, if it is a step.
 * - A `pool length: 50m` line (or `25y`) sets `options.pool_length`, which
 *   intervals sends to Garmin (default 25 m). It is not a step.
 */

export type ParseOptions = {
  sport: WorkoutSport
  /** Zones beyond these counts are ignored by intervals (default 7 each). */
  zoneCounts?: { power?: number; hr?: number; pace?: number }
}

/* ───────────────────────── token matchers ───────────────────────── */

/** Characters that may not immediately precede a token. */
const LEFT_BLOCK = /[A-Za-z0-9_.:/%'"\-^]/
/** Lookahead every token must satisfy at its end. */
const RB = '(?=$|[\\s,;)\\]])'

const PACE_UNIT = '(km|mi|100m|100y|250m|400m|500m)'
const RX = {
  paceAbs: new RegExp(
    `(\\d{1,2}):(\\d{2})(?:/${PACE_UNIT})?(?:-(\\d{1,2}):(\\d{2})(?:/${PACE_UNIT})?)?\\s+pace${RB}`,
    'iy',
  ),
  percent: new RegExp(
    `(?:(\\d+(?:\\.\\d+)?)%?-(\\d+(?:\\.\\d+)?)%|(\\d+(?:\\.\\d+)?)%)(?:\\s+(?:(lthr|hr|pace|ftp)|mmp\\s+((?:\\d+h)?(?:\\d+m)?(?:\\d+s)?)))?${RB}`,
    'iy',
  ),
  watts: new RegExp(`(?:(\\d+)w?-(\\d+)w|(\\d+)w)${RB}`, 'iy'),
  zone: new RegExp(`(z\\d|ss)(?:-(z\\d|ss))?(?:\\s+(hr|pace|power))?${RB}`, 'iy'),
  customZone: new RegExp(`cz(\\d+)(?:-cz(\\d+))?${RB}`, 'iy'),
  cadence: new RegExp(`(\\d+)(?:-(\\d+))?\\s?rpm${RB}`, 'iy'),
  distance: new RegExp(`(\\d+(?:\\.\\d+)?)\\s?(km|mtr|mi|y)${RB}`, 'iy'),
  time: /(?:(\d+)h(?![a-z]))?(?:\s*(\d+)[m'](?![a-z'"]))?(?:\s*(\d+)[s"](?![a-z'"]))?/iy,
  bareSecs: /\s*(\d+)(?=$|\s)/y,
  keyword: new RegExp(`(ramp|freeride|maxeffort)${RB}`, 'iy'),
  intensity: new RegExp(`intensity=([a-z]+)${RB}`, 'iy'),
}

type Invalid = {
  rx: RegExp
  message: (m: RegExpExecArray) => string
  /** Replacement for the matched text, when there's an unambiguous repair. */
  fix?: (m: RegExpExecArray) => string | null
}

const TIME_UNIT_SECS: Record<string, number> = { h: 3600, hr: 3600, hrs: 3600, hour: 3600, hours: 3600, m: 60, "'": 60, min: 60, mins: 60, minute: 60, minutes: 60, s: 1, sec: 1, secs: 1, second: 1, seconds: 1 }
function timeFix(m: RegExpExecArray): string | null {
  const t = /^(\d+(?:\.\d+)?)\s?([a-z']+)$/i.exec(m[0])
  const secs = t ? Number(t[1]) * (TIME_UNIT_SECS[t[2]!.toLowerCase()] ?? NaN) : NaN
  return Number.isFinite(secs) && secs > 0 ? formatDurationToken(secs) : null
}
const UNIT_CASE: Record<string, string> = { hr: 'HR', lthr: 'LTHR', pace: 'Pace', ftp: 'FTP', power: 'Power' }
const VALID_PACE_UNITS = new Set(['km', 'mi', '100m', '100y', '250m', '400m', '500m'])

/** Things that look like syntax but that intervals ignores. Tried after the valid matchers. */
const INVALID: Invalid[] = [
  {
    rx: new RegExp(`\\d+\\.\\d+[hms'](?![a-z])`, 'iy'),
    message: () => 'Decimal times are ignored. Write 1m30s, not 1.5m.',
    fix: timeFix,
  },
  {
    rx: /\d+(?:\.\d+)?\s?(?:mins?|minutes?|secs?|seconds?|hrs?|hours?)(?![a-z])/iy,
    message: () => 'Use h / m / s for time (10m, 30s, 1h). intervals ignores min, sec and hr.',
    fix: timeFix,
  },
  {
    rx: /\d+(?:-\d+)?\s?bpm(?![a-z])/iy,
    message: () => 'Absolute bpm targets are ignored. Use % LTHR (e.g. 85% LTHR), % HR or Z2 HR.',
  },
  {
    rx: /\d+(?:\.\d+)?%(?:lthr|hr|pace|ftp)(?![a-z])/iy,
    message: (m) => `Put a space before the unit: "${m[0].replace('%', '% ')}".`,
    fix: (m) => m[0].replace(/%(\w+)$/, (_, u: string) => `% ${UNIT_CASE[u.toLowerCase()] ?? u}`),
  },
  {
    rx: /z\d(?:hr|pace|power)(?![a-z])/iy,
    message: (m) => `Put a space before the unit: "${m[0].slice(0, 2)} ${m[0].slice(2)}".`,
    fix: (m) => `Z${m[0][1]} ${UNIT_CASE[m[0].slice(2).toLowerCase()] ?? m[0].slice(2)}`,
  },
  {
    rx: /z\d-\d(?![\d])/iy,
    message: (m) => `Zone ranges need the Z twice: "${m[0].replace('-', '-Z')}".`,
    fix: (m) => `Z${m[0][1]}-Z${m[0].slice(-1)}`,
  },
  {
    rx: new RegExp(
      `\\d{1,2}:\\d{2}(?:\\s?/\\s?[a-z0-9]+)?(?:-\\d{1,2}:\\d{2}(?:/[a-z0-9]+)?)?(?:\\s?(?:min)?/[a-z]+)?`,
      'iy',
    ),
    message: () =>
      'Pace needs the word Pace and no spaces: "4:30/km Pace" or "4:30-4:45/km Pace". Units: /km /mi /100m /100y /250m /400m /500m.',
    fix: (m) => {
      const t = m[0].replace(/\s+/g, '').replace(/min\//i, '/')
      const units = [...t.matchAll(/\/([a-z0-9]+)/gi)].map((u) => u[1]!.toLowerCase())
      if (units.some((u) => !VALID_PACE_UNITS.has(u))) return null
      return `${t.toLowerCase()} Pace`
    },
  },
  {
    rx: /\d+(?:-\d+)?\s?spm(?![a-z])/iy,
    message: () => 'Run cadence (spm) is not a supported target.',
  },
  {
    rx: /\d+(?:\.\d+)?k(?![a-z])/iy,
    message: (m) => `Write "${m[0]}m" for kilometres.`,
    fix: (m) => `${m[0]}m`,
  },
  {
    rx: /free\s+ride|max\s+effort/iy,
    message: (m) => `Write "${m[0].replace(/\s+/, '').toLowerCase()}" as one word.`,
    fix: (m) => m[0].replace(/\s+/, '').toLowerCase(),
  },
  {
    rx: /\d+x(?![\w])/y,
    message: () => 'Repeats go on their own line ("3x"), above the steps, not inside a step.',
  },
]

type StepTok = Token & {
  kind: TokenKind
  apply?: (step: WorkoutStep) => void
  /** Duration in seconds / distance in metres for length tokens. */
  length?: { duration?: number; distance?: number }
  target?: 'power' | 'hr' | 'pace' | 'cadence'
  message?: string
  severity?: DiagnosticSeverity
  /** Bare-seconds suffix absorbed into a duration (`5m 140` → 7:20). */
  absorbed?: string
  /** Where the absorbed suffix (with its leading space) starts. */
  absorbedFrom?: number
  /** Replacement text for an invalid token. */
  fix?: string | null
}

function num(s: string | undefined): number {
  return s === undefined ? NaN : Number(s)
}

function mmss(min: string, sec: string): number {
  return Number(min) * 60 + Number(sec)
}

function spec<U extends string>(units: U, a: number | string, b?: number | string): TargetSpec<U> {
  if (b === undefined || b === a) return { units, value: a }
  return { units, start: a, end: b }
}

const DIST_M: Record<string, number> = { km: 1000, mtr: 1, mi: 1609.34, y: 0.9144 }

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

/**
 * Try every matcher at `i`. Valid matchers first (in an order that keeps the
 * longer forms ahead of their prefixes), then the invalid look-alikes.
 */
function matchAt(s: string, i: number, opts: Required<ParseOptions>['zoneCounts']): StepTok | null {
  const exec = (rx: RegExp) => {
    rx.lastIndex = i
    return rx.exec(s)
  }
  let m: RegExpExecArray | null

  if ((m = exec(RX.paceAbs))) {
    const unit = (m[6] ?? m[3])?.toLowerCase()
    const units = (unit ? `secs/${unit}` : 'secs') as PaceUnits
    const a = mmss(m[1]!, m[2]!)
    const b = m[4] !== undefined ? mmss(m[4], m[5]!) : undefined
    const t = spec(units, a, b)
    return { start: i, end: i + m[0].length, kind: 'pace', target: 'pace', apply: (st) => (st.pace = t) }
  }

  if ((m = exec(RX.percent))) {
    const a = m[3] !== undefined ? num(m[3]) : num(m[1])
    const b = m[3] !== undefined ? undefined : num(m[2])
    const suffix = m[4]?.toLowerCase()
    const end = i + m[0].length
    if (m[5] !== undefined) {
      const mmp = parseTimeText(m[5])
      if (mmp) {
        const t: TargetSpec<PowerUnits> = { ...spec<PowerUnits>('%mmp', a, b), mmp_duration: mmp }
        return { start: i, end, kind: 'power', target: 'power', apply: (st) => (st.power = t) }
      }
    }
    if (suffix === 'hr' || suffix === 'lthr') {
      const t = spec<HrUnits>(suffix === 'hr' ? '%hr' : '%lthr', a, b)
      return { start: i, end, kind: 'hr', target: 'hr', apply: (st) => (st.hr = t) }
    }
    if (suffix === 'pace') {
      const t = spec<PaceUnits>('%pace', a, b)
      return { start: i, end, kind: 'pace', target: 'pace', apply: (st) => (st.pace = t) }
    }
    const t = spec<PowerUnits>('%ftp', a, b)
    return { start: i, end, kind: 'power', target: 'power', apply: (st) => (st.power = t) }
  }

  if ((m = exec(RX.watts))) {
    const t =
      m[3] !== undefined ? spec<PowerUnits>('w', num(m[3])) : spec<PowerUnits>('w', num(m[1]), num(m[2]))
    return { start: i, end: i + m[0].length, kind: 'power', target: 'power', apply: (st) => (st.power = t) }
  }

  if ((m = exec(RX.zone))) {
    const suffix = m[3]?.toLowerCase()
    const kind = suffix === 'hr' ? 'hr' : suffix === 'pace' ? 'pace' : 'power'
    const max = opts[kind] ?? 7
    // Sweet spot is a power zone, encoded as the last power zone + 2.
    const zoneNum = (z: string) => (z.toLowerCase() === 'ss' ? (kind === 'power' ? max + 2 : NaN) : num(z.slice(1)))
    const a = zoneNum(m[1]!)
    const b = m[2] !== undefined ? zoneNum(m[2]) : undefined
    const end = i + m[0].length
    const ok = (z: number) => z === max + 2 ? kind === 'power' : z >= 1 && z <= max
    if (!ok(a) || (b !== undefined && !ok(b))) {
      const badZone = !ok(a) ? m[1]! : m[2]!
      return {
        start: i,
        end,
        kind: 'invalid',
        severity: 'warning',
        message: `${badZone.toUpperCase()} isn't one of your ${max} ${kind} zones, so intervals ignores this target.`,
      }
    }
    if (kind === 'hr') {
      const t = spec<HrUnits>('hr_zone', a, b)
      return { start: i, end, kind, target: kind, apply: (st) => (st.hr = t) }
    }
    if (kind === 'pace') {
      const t = spec<PaceUnits>('pace_zone', a, b)
      return { start: i, end, kind, target: kind, apply: (st) => (st.pace = t) }
    }
    const t = spec<PowerUnits>('power_zone', a, b)
    return { start: i, end, kind, target: kind, apply: (st) => (st.power = t) }
  }

  if ((m = exec(RX.customZone))) {
    const t = spec<PowerUnits>('power_zone', `c${m[1]}`, m[2] !== undefined ? `c${m[2]}` : undefined)
    return { start: i, end: i + m[0].length, kind: 'power', target: 'power', apply: (st) => (st.power = t) }
  }

  if ((m = exec(RX.cadence))) {
    const t = spec<CadenceUnits>('rpm', num(m[1]), m[2] !== undefined ? num(m[2]) : undefined)
    return { start: i, end: i + m[0].length, kind: 'cadence', target: 'cadence', apply: (st) => (st.cadence = t) }
  }

  if ((m = exec(RX.distance))) {
    const metres = round2(num(m[1]) * DIST_M[m[2]!.toLowerCase()]!)
    return { start: i, end: i + m[0].length, kind: 'distance', length: { distance: metres } }
  }

  const time = matchTime(s, i)
  if (time) return time

  if ((m = exec(RX.keyword))) {
    const kw = m[1]!.toLowerCase() as 'ramp' | 'freeride' | 'maxeffort'
    return { start: i, end: i + m[0].length, kind: 'keyword', apply: (st) => (st[kw] = true) }
  }

  if ((m = exec(RX.intensity))) {
    const v = m[1]!.toLowerCase()
    return {
      start: i,
      end: i + m[0].length,
      kind: 'keyword',
      apply: (st) => {
        st.intensity = v
        if (v === 'warmup') st.warmup = true
        if (v === 'cooldown') st.cooldown = true
      },
    }
  }

  for (const inv of INVALID) {
    inv.rx.lastIndex = i
    const im = inv.rx.exec(s)
    if (im && im[0].length) {
      return {
        start: i,
        end: i + im[0].length,
        kind: 'invalid',
        severity: 'warning',
        message: inv.message(im),
        fix: inv.fix?.(im) ?? null,
      }
    }
  }
  return null
}

/** `1h2m30s` style text → seconds (used for the `%mmp` duration). */
function parseTimeText(t: string): number | null {
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i.exec(t)
  if (!m || (!m[1] && !m[2] && !m[3])) return null
  return num(m[1] ?? '0') * 3600 + num(m[2] ?? '0') * 60 + num(m[3] ?? '0')
}

function matchTime(s: string, i: number): StepTok | null {
  RX.time.lastIndex = i
  const m = RX.time.exec(s)
  if (!m || (!m[1] && !m[2] && !m[3])) return null
  let end = i + m[0].length
  let secs = num(m[1] ?? '0') * 3600 + num(m[2] ?? '0') * 60 + num(m[3] ?? '0')
  let absorbed: string | undefined
  let absorbedFrom: number | undefined
  if ((m[1] || m[2]) && !m[3]) {
    RX.bareSecs.lastIndex = end
    const b = RX.bareSecs.exec(s)
    if (b) {
      secs += num(b[1])
      absorbed = b[1]
      absorbedFrom = end
      end += b[0].length
    }
  }
  if (!new RegExp(`^${RB}`).test(s.slice(end))) return null
  return { start: i, end, kind: 'duration', length: { duration: secs }, absorbed, absorbedFrom }
}

/** Scan a step body into tokens. */
function scan(s: string, zoneCounts: Required<ParseOptions>['zoneCounts']): StepTok[] {
  const out: StepTok[] = []
  let i = 0
  while (i < s.length) {
    const ch = s[i]!
    if (/\s/.test(ch) || (i > 0 && LEFT_BLOCK.test(s[i - 1]!))) {
      i++
      continue
    }
    const t = matchAt(s, i, zoneCounts)
    if (t) {
      out.push(t)
      i = t.end
    } else {
      i++
    }
  }
  return out
}

/* ───────────────────────── line classification ───────────────────────── */

const BULLET_RX = /^( {0,3})(?:[-*+]|\d+\.(?=\s))\s*/
const SEPARATOR_RX = /^\s*([-*_])(?:\s*\1){2,}\s*$/
const REPEAT_RX = /(?<![\w.])(\d+)x(?![\w])/
const BAD_REPEAT_RX = /(?<![\w.])(?:x\s?\d+|\d+\s?[X×]|\d+\s+x)(?![\w])/
const PHASE_RX = /^\s*(warmup|cooldown)/i
const SOFT_PHASE_RX = /^\s*(warm[\s-]up|cool[\s-]down|wu|cd)\b/i

const VALID_KINDS = new Set<TokenKind>(['duration', 'distance', 'power', 'hr', 'pace', 'cadence', 'keyword'])

type LineCtx = {
  sport: WorkoutSport
  zoneCounts: Required<ParseOptions>['zoneCounts']
  diag: (d: Omit<Diagnostic, 'line' | 'fixes'> & { fixes?: LocalFix[] }) => void
}

/** A fix in line-relative columns (optionally on another line). Converted to absolute offsets. */
type LocalFix = { label: string; edits: Array<{ start: number; end: number; text: string; line?: number }> }
const replaceFix = (start: number, end: number, text: string, label = `Change to “${text}”`): LocalFix => ({
  label,
  edits: [{ start, end, text }],
})

/** Parse one bullet line's content. Returns the step (or null when dropped) and its tokens. */
function parseStep(
  raw: string,
  bulletLen: number,
  ctx: LineCtx,
): { step: WorkoutStep | null; tokens: Token[] } {
  const tokens: Token[] = [{ start: 0, end: bulletLen, kind: 'bullet' }]
  const content = raw.slice(bulletLen)
  const step: WorkoutStep = {}

  // Timed prompts: everything before `<!>` is the cue, verbatim.
  let body = content
  let bodyOff = bulletLen
  let promptText: string | undefined
  const pi = content.indexOf('<!>')
  if (pi >= 0) {
    promptText = content.slice(0, pi)
    tokens.push({ start: bulletLen, end: bulletLen + pi + 3, kind: 'prompt' })
    body = content.slice(pi + 3)
    bodyOff = bulletLen + pi + 3
  }

  // Task-list markers (`- [x] 5m`) are markdown, not cue text.
  const task = /^\[[ xX]\]\s*/.exec(body)
  if (task) {
    body = body.slice(task[0].length)
    bodyOff += task[0].length
  }

  // `ramp` only counts after the step has started; before that it is cue text
  // ("Easy ramp 10m 50-75%" is a flat step called "Easy ramp").
  const scanned = scan(body, ctx.zoneCounts)
  const firstReal = scanned.findIndex((t) => VALID_KINDS.has(t.kind) && !isRampTok(body, t))
  const toks = scanned.filter((t, idx) => !(idx < firstReal && isRampTok(body, t)) && !(firstReal < 0 && isRampTok(body, t)))
  const firstValid = toks.find((t) => VALID_KINDS.has(t.kind))

  if (promptText !== undefined) {
    if (promptText.length) step.text = promptText
  } else {
    const cueEnd = firstValid ? firstValid.start : body.length
    const cue = body
      .slice(0, cueEnd)
      .replace(/\*\*[^*]*\*\*|__[^_]*__/g, '')
      .trim()
    if (cue) {
      const lead = body.length - body.trimStart().length
      tokens.push({ start: bodyOff + lead, end: bodyOff + body.slice(0, cueEnd).trimEnd().length, kind: 'cue' })
      if (firstValid) step.text = cue
    }
  }

  let haveLength = false
  const seenTarget = new Set<string>()
  for (const t of toks) {
    const at = { start: bodyOff + t.start, end: bodyOff + t.end }
    if (t.kind === 'invalid') {
      tokens.push({ ...at, kind: 'invalid' })
      ctx.diag({
        ...at,
        severity: t.severity ?? 'warning',
        message: t.message ?? 'Ignored by intervals.',
        fixes: t.fix ? [replaceFix(at.start, at.end, t.fix)] : undefined,
      })
      continue
    }
    if (t.length) {
      if (t.length.duration === 0 && t.length.distance === undefined) {
        tokens.push({ ...at, kind: 'invalid' })
        ctx.diag({ ...at, severity: 'warning', message: 'A zero-length step is dropped by intervals.' })
        continue
      }
      if (haveLength) {
        tokens.push({ ...at, kind: 'invalid' })
        const from = raw[at.start - 1] === ' ' ? at.start - 1 : at.start
        ctx.diag({
          ...at,
          severity: 'warning',
          message: 'Only the first duration or distance on a line counts. This one is ignored.',
          fixes: [replaceFix(from, at.end, '', 'Remove it')],
        })
        continue
      }
      haveLength = true
      if (t.length.duration !== undefined) step.duration = t.length.duration
      if (t.length.distance !== undefined) step.distance = t.length.distance
      tokens.push({ ...at, kind: t.kind })
      if (t.absorbed) {
        ctx.diag({
          ...at,
          severity: 'warning',
          message: `"${t.absorbed}" after a duration counts as extra seconds (→ ${fmtSecs(t.length.duration ?? 0)}). Remove it or give it a unit.`,
          fixes: t.absorbedFrom !== undefined ? [replaceFix(bodyOff + t.absorbedFrom, at.end, '', `Remove “${t.absorbed}”`)] : undefined,
        })
      }
      if (t.length.duration !== undefined) {
        const min = t.length.duration / 60
        const rawTok = body.slice(t.start, t.end).trim()
        if (/^\d+m$/i.test(rawTok) && min >= (ctx.sport === 'run' ? 100 : 300)) {
          ctx.diag({
            ...at,
            severity: 'warning',
            message: `"${rawTok}" is ${fmtSecs(t.length.duration)} of TIME (m = minutes). For metres write "${rawTok.slice(0, -1)}mtr".`,
            fixes: [replaceFix(at.start, at.end, `${rawTok.slice(0, -1)}mtr`)],
          })
        }
      }
      continue
    }
    if (t.target) {
      if (seenTarget.has(t.target)) {
        ctx.diag({
          ...at,
          severity: 'info',
          message: `Second ${t.target} target on this line: intervals uses the last one.`,
        })
      }
      seenTarget.add(t.target)
    }
    t.apply?.(step)
    tokens.push({ ...at, kind: t.kind })
  }

  if (/press\s+lap/i.test(content)) step.until_lap_press = true

  if (!haveLength) {
    const hasTarget = toks.some((t) => t.target || t.kind === 'keyword')
    ctx.diag({
      start: 0,
      end: raw.length,
      severity: hasTarget ? 'error' : 'info',
      message: hasTarget
        ? 'No duration or distance, so intervals drops this step.'
        : 'Not a step: there is no duration or distance. It shows as a note.',
    })
    return { step: null, tokens }
  }

  // Sport sanity: the grammar is sport-agnostic, so a bare zone/percent on a
  // run silently becomes a POWER target.
  if (ctx.sport === 'run' && step.power && !step.pace && !step.hr) {
    const u = step.power.units
    if (u === 'power_zone' || u === '%ftp') {
      const tok = tokens.find((t) => t.kind === 'power')
      const what = u === 'power_zone' ? 'A bare zone (Z2) is a POWER zone' : 'A bare % is % of FTP (power)'
      const tokText = tok ? raw.slice(tok.start, tok.end) : ''
      const suffixes = u === 'power_zone' ? ['Pace', 'HR'] : ['Pace', 'LTHR']
      ctx.diag({
        start: tok?.start,
        end: tok?.end,
        severity: 'warning',
        message: `${what}. For runs write "Z2 Pace", "80% Pace" or "Z2 HR".`,
        fixes: tok ? suffixes.map((x) => replaceFix(tok.end, tok.end, ` ${x}`, `Make it “${tokText} ${x}”`)) : undefined,
      })
    }
  }

  return { step: cleanStep(step), tokens: tokens.sort((a, b) => a.start - b.start) }
}

function isRampTok(body: string, t: StepTok): boolean {
  return t.kind === 'keyword' && /^ramp$/i.test(body.slice(t.start, t.end))
}

/** Drop undefined keys so the doc matches intervals' JSON shape exactly. */
function cleanStep(s: WorkoutStep): WorkoutStep {
  const out: WorkoutStep = {}
  for (const [k, v] of Object.entries(s)) if (v !== undefined) (out as Record<string, unknown>)[k] = v
  return out
}

export function fmtSecs(sec: number): string {
  const s = Math.round(sec)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  if (h) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
  return `${m}:${String(r).padStart(2, '0')}`
}

/* ───────────────────────── document ───────────────────────── */

export function parseWorkout(text: string, options: ParseOptions): ParseResult {
  const zoneCounts = { power: 7, hr: 7, pace: 7, ...options.zoneCounts }
  const rawLines = text.replace(/\r\n?/g, '\n').split('\n')
  const offsets: number[] = []
  rawLines.reduce((at, l) => (offsets.push(at), at + l.length + 1), 0)
  const toAbs = (ln: number, f: LocalFix): QuickFix => ({
    label: f.label,
    edits: f.edits.map((e) => ({ from: offsets[e.line ?? ln]! + e.start, to: offsets[e.line ?? ln]! + e.end, text: e.text })),
  })
  const lines: ParsedLine[] = []
  const diagnostics: Diagnostic[] = []
  const steps: WorkoutStep[] = []

  let block: { step: WorkoutStep; line: number } | null = null
  // Consecutive note lines since the last blank/step line. intervals folds
  // them into a following repeat's text ("Warmup\n3x").
  let textRun: string[] = []
  let pendingPhase: 'warmup' | 'cooldown' | null = null
  let poolLength: string | null = null

  const closeBlock = () => {
    if (!block) return
    if (!block.step.steps!.length) {
      // Empty repeat: intervals drops it.
      steps.splice(steps.indexOf(block.step), 1)
      lines[block.line]!.kind = 'text'
      // Offer to delete the blank line(s) between the header and the steps below.
      let next = block.line + 1
      while (next < rawLines.length && !rawLines[next]!.trim()) next++
      const fixable = next < rawLines.length && next > block.line + 1 && BULLET_RX.test(rawLines[next]!)
      diagnostics.push({
        line: block.line,
        severity: 'warning',
        message: 'This repeat has no steps. Put its steps directly below it, with no blank line in between.',
        ...(fixable
          ? { fixes: [{ label: 'Remove the blank line', edits: [{ from: offsets[block.line + 1]!, to: offsets[next]!, text: '' }] }] }
          : {}),
      })
    }
    block = null
  }

  rawLines.forEach((raw, ln) => {
    const ctx: LineCtx = {
      sport: options.sport,
      zoneCounts,
      diag: ({ fixes, ...d }) =>
        diagnostics.push({ line: ln, ...d, ...(fixes?.length ? { fixes: fixes.map((f) => toAbs(ln, f)) } : {}) }),
    }
    const phase = pendingPhase
    pendingPhase = null

    if (!raw.trim()) {
      lines.push({ kind: 'blank', tokens: [] })
      textRun = []
      closeBlock()
      return
    }

    const bullet = SEPARATOR_RX.test(raw) ? null : BULLET_RX.exec(raw)
    const run = textRun
    textRun = bullet ? [] : [...textRun, raw.trim()]
    if (bullet) {
      if (bullet[1]) {
        ctx.diag({
          start: 0,
          end: bullet[1].length,
          severity: 'warning',
          message: 'Indented steps can end up out of order in intervals. Remove the leading spaces.',
          fixes: [replaceFix(0, bullet[1].length, '', 'Remove the indent')],
        })
      }
      const { step, tokens } = parseStep(raw, bullet[0].length, ctx)
      if (!step) {
        lines.push({ kind: 'dropped', tokens })
        return
      }
      if (phase) step[phase] = true
      let stepPath: number[]
      if (block) {
        block.step.steps!.push(step)
        stepPath = [steps.indexOf(block.step), block.step.steps!.length - 1]
      } else {
        steps.push(step)
        stepPath = [steps.length - 1]
      }
      lines.push({ kind: 'step', tokens, stepPath })
      return
    }

    // Non-bullet lines: repeat header, phase marker or plain note.
    if (/^\t+\s*[-*+]\s/.test(raw)) {
      ctx.diag({
        severity: 'warning',
        message: 'Tab-indented lines are ignored. Remove the tab.',
        fixes: [replaceFix(0, raw.length - raw.replace(/^\t+/, '').length, '', 'Remove the tab')],
      })
    }

    const rep = REPEAT_RX.exec(raw)
    if (rep && !raw.trimStart().startsWith('#')) {
      const tokens: Token[] = [{ start: rep.index, end: rep.index + rep[0].length, kind: 'repeat' }]
      if (block) {
        ctx.diag({
          start: rep.index,
          end: rep.index + rep[0].length,
          severity: 'warning',
          message:
            'Nested repeats are not supported. This line is ignored and the steps below join the repeat above. Leave a blank line to end that repeat first.',
          fixes: [replaceFix(0, 0, '\n', 'Insert a blank line above (start a new repeat)')],
        })
        lines.push({ kind: 'text', tokens: [{ ...tokens[0]!, kind: 'invalid' }] })
        return
      }
      const step: WorkoutStep = { reps: Number(rep[1]), text: [...run, raw.trim()].join('\n'), steps: [] }
      steps.push(step)
      block = { step, line: ln }
      lines.push({ kind: 'repeat', tokens })
      return
    }

    const ph = PHASE_RX.exec(raw)
    if (ph && !block) {
      pendingPhase = ph[1]!.toLowerCase() as 'warmup' | 'cooldown'
      const start = raw.indexOf(ph[1]!)
      lines.push({ kind: 'phase', tokens: [{ start, end: start + ph[1]!.length, kind: 'phase' }] })
      return
    }

    const pool = POOL_LENGTH_RX.exec(raw)
    if (pool) {
      poolLength = pool[1]!.replace(/\s+/g, '')
      lines.push({ kind: 'text', tokens: [] })
      return
    }

    // Plain note. Flag the likely mistakes.
    const tokens: Token[] = []
    const bad = BAD_REPEAT_RX.exec(raw)
    if (bad) {
      tokens.push({ start: bad.index, end: bad.index + bad[0].length, kind: 'invalid' })
      const n = /\d+/.exec(bad[0])![0]
      ctx.diag({
        start: bad.index,
        end: bad.index + bad[0].length,
        severity: 'warning',
        message: 'intervals only recognises a lowercase "Nx" (like "4x") as a repeat.',
        fixes: [replaceFix(bad.index, bad.index + bad[0].length, `${n}x`)],
      })
    } else if (SOFT_PHASE_RX.test(raw) && !raw.trimStart().startsWith('#')) {
      const word = SOFT_PHASE_RX.exec(raw)![1]!
      const start = raw.indexOf(word)
      const canonical = /^(warm|wu)/i.test(word) ? 'Warmup' : 'Cooldown'
      ctx.diag({
        severity: 'info',
        message: 'Only the exact words "Warmup" / "Cooldown" mark the next step as a warmup / cooldown.',
        fixes: [replaceFix(start, start + word.length, canonical)],
      })
    } else if (!raw.trimStart().startsWith('#') && !block) {
      const toks = scan(raw, zoneCounts)
      if (toks.some((t) => t.length) && toks.some((t) => t.target)) {
        const lead = raw.length - raw.trimStart().length
        ctx.diag({
          severity: 'warning',
          message: 'This looks like a step but has no "- " in front, so intervals treats it as a note.',
          fixes: [replaceFix(lead, lead, '- ', 'Make it a step')],
        })
      }
    }
    lines.push({ kind: 'text', tokens })
  })
  closeBlock()

  // Repeat aggregates, as intervals reports them.
  for (const s of steps) {
    if (!s.steps) continue
    const kids = s.steps
    s.distance = round2((s.reps ?? 1) * kids.reduce((a, k) => a + (k.distance ?? 0), 0))
    if (kids.every((k) => k.duration !== undefined && k.distance === undefined)) {
      s.duration = (s.reps ?? 1) * kids.reduce((a, k) => a + (k.duration ?? 0), 0)
    }
  }

  const doc: WorkoutDoc = poolLength ? { steps, options: { pool_length: poolLength } } : { steps }
  return { doc, lines, diagnostics }
}
