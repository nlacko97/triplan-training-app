import { DEFAULT_PACE_ZONES, DEFAULT_POWER_ZONES } from './resolve'
import { PACE_UNITS, fmtPaceSecs } from './format'
import type { ParseResult, SportSettings, TargetSpec, TextEdit, WorkoutStep } from './types'

/**
 * Programmatic edits to workout text: format values back into intervals
 * syntax and rewrite a single step's line. Used by the chart's drag handles
 * and by quick fixes. Edits always produce syntax the parser round-trips.
 */

/* ───────────────────────── formatting ───────────────────────── */

/** Seconds → `1h30m`, `5m30s`, `45s` (no spaces; intervals reads all of these). */
export function formatDurationToken(sec: number): string {
  const s = Math.max(1, Math.round(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  return `${h ? `${h}h` : ''}${m ? `${m}m` : ''}${r ? `${r}s` : ''}`
}

/** Metres → `1.5km` / `400mtr` (never `m`, which means minutes). */
export function formatDistanceToken(m: number): string {
  if (m >= 1000 && Math.round(m) % 100 === 0) return `${Math.round(m) / 1000}km`
  return `${Math.round(m)}mtr`
}

const num = (v: number) => String(Math.round(v * 10) / 10)

function range(spec: TargetSpec, f: (v: number | string) => string): string {
  if (spec.value !== undefined) return f(spec.value)
  return `${f(spec.start!)}-${f(spec.end!)}`
}

/** A target back to canonical syntax (`88-94%`, `Z2 Pace`, `4:30-4:45/km Pace`, …). */
export function formatTarget(kind: 'power' | 'hr' | 'pace' | 'cadence', spec: TargetSpec, powerZoneCount = 7): string {
  const zone = (z: number | string, suffix = '') => {
    // Custom power zones are stored as "c1" and written CZ1.
    if (typeof z === 'string') return `CZ${z.replace(/^c/i, '')}`
    return kind === 'power' && z === powerZoneCount + 2 ? 'SS' : `Z${z}${suffix}`
  }
  switch (spec.units) {
    case '%ftp':
      return `${range(spec, (v) => num(Number(v)))}%`
    case 'w':
      return `${range(spec, (v) => String(Math.round(Number(v))))}w`
    case 'power_zone':
      return range(spec, (z) => zone(z as number))
    case '%mmp': {
      const d = spec.mmp_duration ?? 300
      return `${range(spec, (v) => num(Number(v)))}% MMP ${formatDurationToken(d)}`
    }
    case '%hr':
      return `${range(spec, (v) => num(Number(v)))}% HR`
    case '%lthr':
      return `${range(spec, (v) => num(Number(v)))}% LTHR`
    case 'hr_zone':
      return `${range(spec, (z) => zone(z as number))} HR`
    case '%pace':
      return `${range(spec, (v) => num(Number(v)))}% Pace`
    case 'pace_zone':
      return `${range(spec, (z) => zone(z as number))} Pace`
    case 'rpm':
      return `${range(spec, (v) => String(Math.round(Number(v))))}rpm`
    default: {
      // Absolute pace: secs, secs/km, secs/mi, …
      const unit = spec.units === 'secs' ? '' : `/${spec.units.replace('secs/', '')}`
      return `${range(spec, (v) => fmtPaceSecs(Number(v)))}${unit} Pace`
    }
  }
}

/* ───────────────────────── applying edits ───────────────────────── */

/** Apply absolute-offset edits (non-overlapping) to `text`. */
export function applyEdits(text: string, edits: TextEdit[]): string {
  let out = text
  for (const e of [...edits].sort((a, b) => b.from - a.from)) {
    out = out.slice(0, e.from) + e.text + out.slice(e.to)
  }
  return out
}

/** Absolute offset of the start of each line. */
export function lineOffsets(text: string): number[] {
  const out = [0]
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') out.push(i + 1)
  return out
}

function lineOfPath(parsed: ParseResult, path: number[]): number {
  const key = path.join('.')
  return parsed.lines.findIndex((l) => l.stepPath?.join('.') === key)
}

/** Replace a step's duration/distance token. */
export function setStepLength(
  text: string,
  parsed: ParseResult,
  path: number[],
  length: { duration: number } | { distance: number },
): string {
  const line = lineOfPath(parsed, path)
  if (line < 0) return text
  const tok = parsed.lines[line]!.tokens.find((t) => t.kind === 'duration' || t.kind === 'distance')
  if (!tok) return text
  const at = lineOffsets(text)[line]!
  const value = 'duration' in length ? formatDurationToken(length.duration) : formatDistanceToken(length.distance)
  return applyEdits(text, [{ from: at + tok.start, to: at + tok.end, text: value }])
}

/** Replace the (last, i.e. effective) target token of one kind on a step's line. */
export function setStepTarget(
  text: string,
  parsed: ParseResult,
  path: number[],
  kind: 'power' | 'hr' | 'pace',
  spec: TargetSpec,
  powerZoneCount = 7,
): string {
  const line = lineOfPath(parsed, path)
  if (line < 0) return text
  const toks = parsed.lines[line]!.tokens.filter((t) => t.kind === kind)
  const tok = toks[toks.length - 1]
  if (!tok) return text
  const at = lineOffsets(text)[line]!
  return applyEdits(text, [{ from: at + tok.start, to: at + tok.end, text: formatTarget(kind, spec, powerZoneCount) }])
}

/* ───────────────────────── intensity nudging ───────────────────────── */

/**
 * New target spec for a step whose primary target should sit at `toFrac`
 * (fraction of threshold), keeping its units and range width. Zones snap to
 * the zone containing the new level; percentages round to 1 %, watts to 5 W,
 * paces to 5 s. Returns null for units we can't move (custom zones, MMP).
 */
export function retargetIntensity(
  kind: 'power' | 'hr' | 'pace',
  spec: TargetSpec,
  fromFrac: number,
  toFrac: number,
  settings: SportSettings,
): TargetSpec | null {
  if (!(fromFrac > 0) || !(toFrac > 0)) return null
  const ratio = toFrac / fromFrac
  const scale = (step: number, f: (v: number) => number) => (v: number | string | undefined) =>
    v === undefined ? undefined : Math.max(step, Math.round(f(Number(v)) / step) * step)
  const withValues = (map: (v: number | string | undefined) => number | undefined): TargetSpec => {
    const out: TargetSpec = { units: spec.units }
    if (spec.value !== undefined) out.value = map(spec.value)
    if (spec.start !== undefined) out.start = map(spec.start)
    if (spec.end !== undefined) out.end = map(spec.end)
    if (spec.mmp_duration !== undefined) out.mmp_duration = spec.mmp_duration
    return out
  }

  switch (spec.units) {
    case '%ftp':
    case '%pace':
    case '%lthr':
    case '%hr':
      return withValues(scale(1, (v) => v * ratio))
    case 'w':
      return withValues(scale(5, (v) => v * ratio))
    case 'power_zone':
    case 'pace_zone':
    case 'hr_zone': {
      if (typeof (spec.value ?? spec.start) === 'string') return null
      const zones =
        spec.units === 'power_zone'
          ? settings.powerZones?.length ? settings.powerZones : DEFAULT_POWER_ZONES
          : spec.units === 'pace_zone'
            ? settings.paceZones?.length ? settings.paceZones : DEFAULT_PACE_ZONES
            : settings.hrZones?.length && settings.lthr
              ? settings.hrZones.map((b) => (b / settings.lthr!) * 100)
              : null
      if (!zones) return null
      const pct = toFrac * 100
      let target = zones.findIndex((u) => pct <= u) + 1
      if (target <= 0) target = zones.length
      const current = Number(spec.value ?? spec.start)
      const shift = target - current
      const clamp = (z: number) => Math.min(zones.length, Math.max(1, z))
      return withValues((v) => (v === undefined ? undefined : clamp(Number(v) + shift)))
    }
    case '%mmp':
      return null
    default:
      // Absolute pace in seconds per unit: faster = fewer seconds.
      if (spec.units === 'secs' || spec.units in PACE_UNITS_BY_SPEC) {
        return withValues(scale(5, (v) => v / ratio))
      }
      return null
  }
}

const PACE_UNITS_BY_SPEC = Object.fromEntries(Object.keys(PACE_UNITS).map((k) => [`secs/${k}`, true]))

/** The step at a doc path. */
export function stepAt(steps: WorkoutStep[], path: number[]): WorkoutStep | undefined {
  const top = steps[path[0]!]
  return path.length > 1 ? top?.steps?.[path[1]!] : top
}
