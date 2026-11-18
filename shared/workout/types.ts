/**
 * Workout-builder types. `WorkoutDoc` / `WorkoutStep` deliberately mirror the
 * `workout_doc` JSON that intervals.icu returns for a parsed workout, field for
 * field (snake_case included), so our parse can be diffed against theirs.
 */

import type { HrSpeedModel } from './hrPace'

export type WorkoutSport = 'run' | 'bike' | 'swim'

/** intervals.icu activity type for each builder sport. */
export const INTERVALS_TYPE: Record<WorkoutSport, 'Run' | 'Ride' | 'Swim'> = {
  run: 'Run',
  bike: 'Ride',
  swim: 'Swim',
}

export type PowerUnits = '%ftp' | 'w' | 'power_zone' | '%mmp'
export type HrUnits = '%hr' | '%lthr' | 'hr_zone'
export type PaceUnits =
  | '%pace'
  | 'pace_zone'
  | 'secs/km'
  | 'secs/mi'
  | 'secs/100m'
  | 'secs/100y'
  | 'secs/250m'
  | 'secs/400m'
  | 'secs/500m'
  /** Absolute pace without a distance unit: the sport's default pace unit. */
  | 'secs'
export type CadenceUnits = 'rpm'

/**
 * One target dimension. Single values use `value`, ranges and ramps use
 * `start`/`end`. Zone values are numbers, custom power zones are `"c1"` etc.
 */
export type TargetSpec<U extends string = string> = {
  units: U
  value?: number | string
  start?: number | string
  end?: number | string
  /** `%mmp` only: the MMP duration in seconds (`60% MMP 5m` → 300). */
  mmp_duration?: number
}

export type WorkoutStep = {
  text?: string
  /** Seconds. Time-based steps carry it from the text; distance steps get an estimate from `resolveWorkout`. */
  duration?: number
  /** Metres. */
  distance?: number
  power?: TargetSpec<PowerUnits>
  hr?: TargetSpec<HrUnits>
  pace?: TargetSpec<PaceUnits>
  cadence?: TargetSpec<CadenceUnits>
  ramp?: true
  freeride?: true
  maxeffort?: true
  until_lap_press?: true
  warmup?: true
  cooldown?: true
  intensity?: string
  /** Repeat block: `reps` × `steps`. Nested repeats don't exist in the grammar. */
  reps?: number
  steps?: WorkoutStep[]
}

export type WorkoutDoc = {
  steps: WorkoutStep[]
  /** Workout-level settings intervals reads from the text (`pool length: 50m`). */
  options?: { pool_length?: string }
}

/* ───────────────────────── parse metadata ───────────────────────── */

export type TokenKind =
  | 'bullet'
  | 'cue'
  | 'duration'
  | 'distance'
  | 'power'
  | 'hr'
  | 'pace'
  | 'cadence'
  | 'keyword'
  | 'repeat'
  | 'phase'
  | 'prompt'
  /** Looks like syntax but intervals ignores it (see the line's diagnostics). */
  | 'invalid'

export type Token = { start: number; end: number; kind: TokenKind }

export type DiagnosticSeverity = 'error' | 'warning' | 'info'

/** A replacement in the whole text, by absolute character offsets. */
export type TextEdit = { from: number; to: number; text: string }

/** One-click repair offered with a diagnostic. */
export type QuickFix = { label: string; edits: TextEdit[] }

export type Diagnostic = {
  /** 0-based line index. */
  line: number
  start?: number
  end?: number
  severity: DiagnosticSeverity
  message: string
  fixes?: QuickFix[]
}

export type LineKind =
  | 'blank'
  | 'step'
  /** A bullet line intervals drops (no duration/distance). */
  | 'dropped'
  | 'repeat'
  | 'phase'
  | 'text'

export type ParsedLine = {
  kind: LineKind
  tokens: Token[]
  /** Index path into `doc.steps` for step lines: `[i]` or `[i, j]` inside a repeat. */
  stepPath?: number[]
}

export type ParseResult = {
  doc: WorkoutDoc
  lines: ParsedLine[]
  diagnostics: Diagnostic[]
}

/* ───────────────────────── athlete settings ───────────────────────── */

/**
 * The subset of an intervals.icu `sportSettings` entry the resolver needs.
 * Zones are intervals' own encoding: power and pace zones are upper bounds in
 * % of FTP / threshold speed, HR zones are upper bounds in bpm. A top bound of
 * 999 means "open ended".
 */
export type SportSettings = {
  ftp?: number | null
  lthr?: number | null
  maxHr?: number | null
  restingHr?: number | null
  /** Threshold pace as a SPEED in m/s (intervals' `threshold_pace`). */
  thresholdPace?: number | null
  /** intervals' `pace_units`: MINS_KM, MINS_MILE, SECS_100M, SECS_100Y, SECS_500M … */
  paceUnits?: string | null
  powerZones?: number[] | null
  hrZones?: number[] | null
  paceZones?: number[] | null
  powerZoneNames?: string[] | null
  hrZoneNames?: string[] | null
  paceZoneNames?: string[] | null
  /** Power-duration model for `%mmp` targets: P(t) ≈ CP + W'/t. */
  criticalPower?: number | null
  wPrime?: number | null
  /** Runs only: the athlete's own HR → speed fit, to show HR targets as paces. */
  hrSpeedModel?: HrSpeedModel | null
}

export type AthleteWorkoutSettings = Record<WorkoutSport, SportSettings>
