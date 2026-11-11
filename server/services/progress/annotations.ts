import type { Annotation, AnnotationsResponse, PhaseBand, ThresholdSeries } from '~~/shared/progress'

/**
 * The shared annotation layer for time-series charts (<TimelineMarkers>):
 * races, tests, threshold changes, illness / injury / travel from the
 * athlete's notebook, plan phases. Pure. OWNER-ONLY: never feed this into a
 * friend-facing response.
 */

export const TEST_TITLE_RE = /\b(test|time[- ]trial|tt|css|ftp|critical speed|cp\d*)\b/i
const ILLNESS_RE = /\b(sick|ill|illness|virus|flu|cold|covid|fever|gi bug|stomach|infection)\b/i
const TRAVEL_RE = /\b(travel|trip|flight|ski|holiday|vacation|away|abroad)\b/i

export type NoteInput = { kind: string; title: string; body: string; effectiveDate: string | null; expiresAt: string | null }
export type RaceInput = { id: number; name: string; date: string; priority: string | null }
export type ActivityInput = { externalId: string; date: string; title: string | null; isRace: boolean | null }

const fmtPace = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`
const THRESHOLD_LABEL = {
  ftp: (v: number) => `FTP ${Math.round(v)} W`,
  runPace: (v: number) => `Run threshold ${fmtPace(v)}/km`,
  css: (v: number) => `CSS ${fmtPace(v)}/100 m`,
  lthrRun: (v: number) => `Run LTHR ${Math.round(v)}`,
} as const

export function buildAnnotations(args: {
  from: string
  to: string
  races: RaceInput[]
  activities: ActivityInput[]
  notes: NoteInput[]
  thresholds: ThresholdSeries
  phases: PhaseBand[]
}): AnnotationsResponse {
  const { from, to } = args
  const inWin = (d: string, end?: string | null) => (end ?? d) >= from && d <= to
  const markers: Annotation[] = []

  for (const r of args.races) {
    if (!inWin(r.date)) continue
    markers.push({ date: r.date, end: null, kind: 'race', label: r.priority ? `${r.priority} · ${r.name}` : r.name, activityId: null })
  }
  for (const a of args.activities) {
    if (!inWin(a.date) || !a.title || a.isRace) continue
    if (TEST_TITLE_RE.test(a.title) && !markers.some((m) => m.date === a.date && m.kind === 'test')) {
      markers.push({ date: a.date, end: null, kind: 'test', label: a.title, activityId: a.externalId })
    }
  }
  for (const n of args.notes) {
    if (!n.effectiveDate) continue
    let kind: Annotation['kind'] | null = null
    // Titles only: bodies mention "cold water", "ill-timed" and the like.
    if (ILLNESS_RE.test(n.title) && (n.kind === 'injury' || n.kind === 'constraint' || n.kind === 'calibration')) kind = 'illness'
    else if (n.kind === 'injury') kind = 'injury'
    else if (n.kind === 'constraint' && TRAVEL_RE.test(n.title)) kind = 'travel'
    else if (n.kind === 'test_result' && !markers.some((m) => m.date === n.effectiveDate && (m.kind === 'test' || m.kind === 'race'))) kind = 'test'
    if (!kind) continue
    const end = n.expiresAt && n.expiresAt > n.effectiveDate ? n.expiresAt : null
    if (!inWin(n.effectiveDate, end)) continue
    markers.push({ date: n.effectiveDate, end, kind, label: n.title, activityId: null })
  }
  for (const key of ['ftp', 'runPace', 'css'] as const) {
    const steps = args.thresholds[key]
    // The first step is where the history starts, not a change.
    for (let i = 1; i < steps.length; i++) {
      const s = steps[i]!
      if (!inWin(s.date)) continue
      const prev = steps[i - 1]!.value
      markers.push({ date: s.date, end: null, kind: 'threshold', label: `${THRESHOLD_LABEL[key](s.value)} (was ${key === 'ftp' ? Math.round(prev) : fmtPace(prev)})`, activityId: null })
    }
  }
  markers.sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind))
  return { markers, phases: args.phases.filter((p) => p.end >= from && p.start <= to) }
}
