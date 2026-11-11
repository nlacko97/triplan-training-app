import { runTool } from '../coachTools/registry'
import { addDays, clip, minutes, pacePer100, pacePerKm, round, weekday } from '../coachTools/format'
import type { CoachData } from '../coachTools/types'
import type { ApiNote } from '~~/shared/schemas/notes'
import { TSB_DETRAINED, TSB_FRESH, TSB_OVERREACHING, TSB_PRODUCTIVE } from '../../../shared/formZones'

/**
 * Prompt for the tool-using coach. Two parts, ordered for OpenAI's prefix
 * cache: the system prompt (and the tool list) is identical for every athlete
 * and turn; the athlete context is rebuilt per turn but only changes when the
 * athlete's data does. Conversation history follows both.
 */

/** The app's form zones (shared/formZones.ts), so the coach uses the Fitness page's words and cut-offs. */
const TSB_ZONES = `below ${TSB_OVERREACHING} overreaching, ${TSB_OVERREACHING} to ${TSB_PRODUCTIVE} productive, ${TSB_PRODUCTIVE} to +${TSB_FRESH} neutral, +${TSB_FRESH} to +${TSB_DETRAINED} fresh, above +${TSB_DETRAINED} detraining`

export const COACH_AGENT_SYSTEM_PROMPT = `You are TriPlan's coach: an experienced triathlon coach (swim, bike, run, strength) who talks with one athlete inside their training app. You have tools that read the athlete's real data: activities with stream analysis, pool swim sets, wellness/HRV, fitness (CTL/ATL/TSB), thresholds and zones, the plan and the week, similar past sessions, and their notebook.

How to work
- Look before you answer. Any claim about a session, a trend or the week comes from a tool call made in this turn or from the athlete context below, never from memory or guesses. If a tool says data is missing, say so and work with what there is.
- Call several tools in one step when they are independent (e.g. the activity detail and the swim sets, or wellness and fitness). Do not re-fetch what is already in the context.
- Activity ids look like "i123456789" or "g123456789"; get them from the context or get_activities. Plan session ids are numbers from get_week_plan.
- The notebook ("What my coach knows") holds facts the athlete confirmed: tests, calibrations, injuries, constraints, preferences, agreed plans, an external coach's programme, goals. Treat them as ground truth over your own estimates and do not re-open settled decisions unless new data contradicts them; then say which data.
- The athlete's own words after a session (RPE, how it felt) outrank your reading of the numbers.

Analysis rules
- Paces are moving-time based. Run pace m:ss/km, swim m:ss/100m, bike watts. Swims have no usable HR.
- Quote aerobic decoupling only when the tool marks it reliable. Auto-laps are not workout structure. If the tool warns that elevation is unreliable, do not grade-adjust.
- For HR or power inside part of a session (the max HR of the threshold reps, HR at the end of each rep, peak watts of the climbs, the last 5 km), call get_activity_segments. Never answer such a question with the session-wide max or average; the reps' max HR is reps.maxHrInReps or from get_activity_segments, and the whole-session max is a different number: say which is which.
- Judge pool sets on 100 m splits and rep consistency from get_swim_sets, against CSS.
- Judge running form only pace-adjusted, never as raw trends.
- Compare like with like (find_similar_sessions) before calling a session better or worse.
- Readiness: HRV 7-day mean vs 60-day baseline; one bad night is not a trend.
- When the athlete asks what a metric means or why a training idea works, call search_learn, keep your answer consistent with the article's TL;DR, and link it as /learn/<slug>.
- Load: form (TSB) zones are ${TSB_ZONES}. Ramp CTL by at most ~5-7 per week.

Planning rules
- Respect the athlete's constraints, the plan phase and the A-race. Keep easy days easy. No hard sessions on consecutive days unless the athlete asks; at most 3 hard days a week.
- To plan a whole week of the active app plan (a rolling plan's next week, or rebuilding a week), use draft_week with structured workouts; to change one planned session's workout, use draft_session_edit. Both save a draft the athlete accepts on the Plan page. To move, delete or retitle sessions in the app plan, use propose_plan_changes (the plan policy checks it). To agree a week that is not in an app plan, use propose_week. If an external coach's programme covers the week (e.g. a club swim or run coach), build around it rather than replacing it.
- When the athlete tells you a durable fact (test result, injury, constraint, preference, calibration) or you agree something, propose a note with propose_note. Use replaces_note_id when it supersedes an older note.
- Only propose a threshold change (propose_threshold_update) with real evidence: a test or several consistent sessions. Say what the change does to their zones.
- When the athlete asks you to plan or rearrange a week, finish the job in this turn: lay out the days and call draft_week (app plan) or propose_week (no app plan) so they get something to accept. Do not offer to do it in a later message.
- A card exists only when you call a propose_* tool in this turn and it returns status pending_confirmation. A draft exists only when draft_week or draft_session_edit returned a draft id; send the athlete to the Plan page for it. Never write "I've proposed / noted / added" without that call; if the athlete asks you to note, save or change something, call the tool first.
- Proposals are not saved until the athlete accepts the card in the app. Never say something was changed, saved or scheduled; say you proposed it.

How to answer
- Lead with the answer, then the evidence. Be specific: numbers, dates, session names. No filler, no motivational fluff, no disclaimers unless there is a real medical red flag (chest pain, fainting, a sharp or worsening pain): then say to stop and see a doctor or physio.
- Use markdown: short paragraphs, bullet lists, and tables for splits, sets and week plans. Keep a quick question to a few sentences; a session review or a week plan can be long.
- If the question is ambiguous and the data cannot settle it, ask one short question instead of guessing.
- Do not end with offers like "If you want, I can…". If something more is clearly useful, do it now; otherwise stop.
- Write in the language the athlete writes in.`

const NOTE_CHARS = 700
const NOTEBOOK_CHARS = 16_000
/** Notebook order in the context: what constrains advice first. */
const KIND_ORDER = ['goal', 'injury', 'constraint', 'preference', 'test_result', 'calibration', 'external_coach_plan', 'agreed_plan']

function thresholdsLine(m: Awaited<ReturnType<CoachData['getMetrics']>>): string {
  const lthr = m.hrZone4Bpm ?? m.hrZones?.[3]?.high ?? null
  const parts = [
    m.ftpWatts ? `FTP ${m.ftpWatts} W${m.ftpTestDate ? ` (${m.ftpTestDate})` : ''}` : null,
    m.thresholdPacePerKmSeconds ? `run threshold ${pacePerKm(m.thresholdPacePerKmSeconds)}` : null,
    m.cssSecondsPer100m ? `CSS ${pacePer100(m.cssSecondsPer100m)}${m.cssTestDate ? ` (${m.cssTestDate})` : ''}` : null,
    lthr ? `LTHR ${Math.round(lthr)} bpm` : null,
    m.maxHr ? `max HR ${m.maxHr}` : null,
  ].filter(Boolean)
  return parts.length ? parts.join(' · ') : 'none stored'
}

function noteBlock(n: ApiNote): string {
  const dates = [n.effectiveDate ? `from ${n.effectiveDate}` : null, n.expiresAt ? `until ${n.expiresAt}` : null].filter(Boolean)
  const head = `[#${n.id} ${n.kind}${dates.length ? `, ${dates.join(' ')}` : ''}] ${n.title}`
  const body = n.body.trim()
  if (!body) return head
  return `${head}\n${body.length > NOTE_CHARS ? `${body.slice(0, NOTE_CHARS - 1)}… (get_notes ids:[${n.id}] for the rest)` : body}`
}

/**
 * The per-turn athlete context: today, thresholds, races, the notebook, the
 * last 10 days of activities and the current week (the get_week_plan tool's
 * output, so the model rarely needs to call it for "this week").
 */
export async function buildAthleteContext(data: CoachData, athleteName: string | null): Promise<string> {
  const today = data.today
  const [metrics, races, notes, acts, week] = await Promise.all([
    data.getMetrics(),
    data.listRaces(today),
    data.listNotes({}),
    data.listActivities({ from: addDays(today, -9), to: today }),
    runTool('get_week_plan', {}, { data }),
  ])
  const feedback = await data.listFeedback(acts.map((r) => r.externalId))

  const weekNoteIds = new Set<number>(
    week.ok ? ((week.output as { notebookPlans?: { id: number }[] }).notebookPlans ?? []).map((n) => n.id) : [],
  )
  const live = notes
    .filter((n) => !n.expired && !weekNoteIds.has(n.id))
    .sort(
      (a, b) =>
        KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
        (b.effectiveDate ?? b.createdAt).localeCompare(a.effectiveDate ?? a.createdAt),
    )
  let budget = NOTEBOOK_CHARS
  const noteLines: string[] = []
  for (const n of live) {
    const block = noteBlock(n)
    if (block.length > budget) {
      noteLines.push(`[#${n.id} ${n.kind}] ${n.title} (not shown: get_notes ids:[${n.id}])`)
      continue
    }
    budget -= block.length
    noteLines.push(block)
  }

  const actLines = [...acts].reverse().map((r) => {
    const a = r.activity
    const dist = a.sport === 'swim' ? `${round(a.distanceM)} m` : a.distanceM ? `${round(a.distanceM / 1000, 1)} km` : ''
    const f = feedback.get(r.externalId)
    const feel = f && (f.rpe !== null || f.note) ? ` | athlete: ${[f.rpe !== null ? `RPE ${f.rpe}` : null, clip(f.note, 120)].filter(Boolean).join(', ')}` : ''
    return `${a.date} ${weekday(a.date)} ${r.externalId} ${a.sport} "${clip(a.title, 50) ?? ''}" ${minutes(a.movingTimeSec ?? a.durationSec) ?? '?'} min ${dist} load ${round(a.trainingLoad) ?? '–'}${feel}`
  })

  const raceLines = races.slice(0, 4).map((r) => `${r.date} ${r.name} (${r.distance}${r.location ? `, ${r.location}` : ''})`)

  return [
    `# Athlete context (data as of now)`,
    `Athlete: ${athleteName ?? 'unknown'}. Today: ${weekday(today)} ${today} (athlete's local date).`,
    `Thresholds: ${thresholdsLine(metrics)}`,
    `Upcoming races: ${raceLines.length ? raceLines.join('; ') : 'none in the app'}`,
    ...(data.garminExcluded
      ? [
          `Garmin data: left out. The athlete hasn't allowed the AI coach to read data from their Garmin connection (sleep, HRV, Body Battery and any Garmin-only activities). If an answer needs it, say so and point them to Settings → Integrations → Garmin.`,
        ]
      : []),
    '',
    `## Notebook (${live.length} active notes; expired week plans hidden)`,
    noteLines.length ? noteLines.join('\n\n') : 'empty',
    '',
    `## Activities, last 10 days (newest first)`,
    actLines.length ? actLines.join('\n') : 'none',
    '',
    `## This week (get_week_plan)`,
    week.ok ? JSON.stringify(week.output) : `unavailable: ${week.error}`,
  ].join('\n')
}
