import { runTool } from '../coachTools/registry'
import { clip, mean, round } from '../coachTools/format'
import type { CoachData } from '../coachTools/types'
import type { DebriefHeadline } from '~~/shared/schemas/debrief'

/**
 * Deterministic debrief facts for one activity, read through the same coach
 * tools the chat coach uses: the activity detail (stream analysis), the plan
 * for that day, the closest earlier sessions and, for pool swims, the sets.
 * `headline` is what the cards show; the rest feeds the written summary.
 */

export type DebriefFacts = {
  headline: DebriefHeadline
  detail: unknown
  similar: unknown
  swimSets: unknown
  planned: string | null
  notebookPlan: string | null
}

type Detail = {
  sport?: string
  title?: string
  summary?: {
    moving?: string
    distance?: string
    pace?: string
    speedKmh?: number
    load?: number
    hr?: { avg?: number }
    power?: { avg?: number; np?: number }
  }
}

type Similar = { matches?: { vsTarget?: { paceSecPerKm?: number; pacePer100?: number; npW?: number; hr?: number } }[] }

type WeekPlan = {
  days?: { rows?: (string | null)[][] }
  notebookPlans?: { title: string; body: string }[]
}

function numbersLine(d: Detail): string | null {
  const s = d.summary
  if (!s) return null
  const parts = [
    s.moving,
    s.distance,
    s.pace,
    s.speedKmh ? `${s.speedKmh} km/h` : null,
    s.power?.np ? `NP ${s.power.np} W` : s.power?.avg ? `${s.power.avg} W` : null,
    s.hr?.avg ? `HR ${s.hr.avg}` : null,
    s.load ? `load ${s.load}` : null,
  ].filter(Boolean)
  return parts.length ? parts.join(' · ') : null
}

/** "8 s/km faster than your last 3 similar runs, HR 2 bpm lower". Matches report match − this session. */
export function vsSimilarLine(sport: string, similar: Similar): string | null {
  const m = (similar.matches ?? []).slice(0, 3)
  if (m.length < 2) return null
  const avg = (pick: (v: NonNullable<Similar['matches']>[number]['vsTarget']) => number | undefined) => {
    const xs = m.map((x) => pick(x.vsTarget)).filter((v): v is number => typeof v === 'number')
    return xs.length >= 2 ? mean(xs) : null
  }
  const label = `your last ${m.length} similar ${sport === 'bike' ? 'rides' : sport === 'swim' ? 'swims' : 'runs'}`
  const parts: string[] = []
  if (sport === 'run') {
    const d = avg((v) => v?.paceSecPerKm)
    if (d !== null && Math.abs(d) >= 3) parts.push(`${Math.abs(Math.round(d))} s/km ${d > 0 ? 'faster' : 'slower'} than ${label}`)
  } else if (sport === 'swim') {
    const d = avg((v) => v?.pacePer100)
    if (d !== null && Math.abs(d) >= 1) parts.push(`${Math.abs(round(d, 1)!)} s/100m ${d > 0 ? 'faster' : 'slower'} than ${label}`)
  } else if (sport === 'bike') {
    const d = avg((v) => v?.npW)
    if (d !== null && Math.abs(d) >= 5) parts.push(`NP ${Math.abs(Math.round(d))} W ${d < 0 ? 'higher' : 'lower'} than ${label}`)
  }
  const hr = sport === 'swim' ? null : avg((v) => v?.hr)
  if (hr !== null && Math.abs(hr) >= 2) {
    const s = `HR ${Math.abs(Math.round(hr))} bpm ${hr > 0 ? 'lower' : 'higher'}`
    parts.push(parts.length ? s : `${s} than ${label}`)
  }
  return parts.length ? parts.join(', ') : `in line with ${label}`
}

export async function buildDebriefFacts(data: CoachData, externalId: string, date: string): Promise<DebriefFacts> {
  const ctx = { data }
  const [detailRes, similarRes, weekRes] = await Promise.all([
    runTool('get_activity_detail', { id: externalId }, ctx),
    runTool('find_similar_sessions', { id: externalId, limit: 3 }, ctx),
    runTool('get_week_plan', { week_of: date }, ctx),
  ])
  if (!detailRes.ok) throw new Error(detailRes.error)
  const detail = detailRes.output as Detail
  const sport = detail.sport ?? 'other'
  const swimRes = sport === 'swim' ? await runTool('get_swim_sets', { ids: [externalId] }, ctx) : null
  const similar = similarRes.ok ? (similarRes.output as Similar) : {}
  const week = weekRes.ok ? (weekRes.output as WeekPlan) : {}
  const planned = (week.days?.rows ?? []).find((r) => r[0] === date)?.[2] ?? null
  const notebookPlan = week.notebookPlans?.length
    ? week.notebookPlans.map((n) => `${n.title}: ${clip(n.body, 700)}`).join('\n')
    : null

  return {
    headline: {
      numbers: numbersLine(detail),
      planned: planned ?? null,
      vsSimilar: vsSimilarLine(sport, similar),
    },
    detail,
    similar: similarRes.ok ? similarRes.output : null,
    swimSets: swimRes?.ok ? swimRes.output : null,
    planned: planned ?? null,
    notebookPlan,
  }
}

export const DEBRIEF_INSTRUCTIONS = `You write the short debrief a triathlon coach sends right after a session. Input: the session's analysed data, what was planned, the closest earlier sessions, and notebook facts about the athlete.
Write 2-4 plain sentences: no headings, no lists, no greeting. Refer to the session by its day relative to \`today\` (today, yesterday, or the weekday). Say what the session was and how it went against the plan or the athlete's similar sessions, with one or two concrete numbers. Mention one thing worth noticing (pacing, drift, a split, a rep that faded, HR vs effort, heat) only if the data shows it. If a notebook injury or constraint is relevant, connect it. Never invent numbers. Do not quote aerobic decoupling unless it is marked reliable. Swims have no HR. Do not give a training plan.`

/** Model input for the written summary: the facts without the UI headline, plus relevant notebook titles. */
export function debriefModelInput(
  facts: DebriefFacts,
  notes: { kind: string; title: string; body: string }[],
  today: string,
): string {
  const relevant = notes
    .filter((n) => ['injury', 'constraint', 'calibration', 'goal'].includes(n.kind))
    .slice(0, 10)
    .map((n) => `- ${n.kind}: ${n.title}${n.body ? ` (${clip(n.body, 160)})` : ''}`)
  const date = (facts.detail as { date?: string } | null)?.date ?? null
  return JSON.stringify({
    // Debriefs can land the next morning: say "yesterday's ride", not "today's".
    today,
    sessionDate: date,
    session: facts.detail,
    plannedThatDay: facts.planned,
    agreedWeekPlan: facts.notebookPlan,
    similarSessions: facts.similar,
    swimSets: facts.swimSets,
    notebook: relevant,
  })
}
