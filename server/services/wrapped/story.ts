/**
 * The coach's short story for a Wrapped. The cheap model gets ONLY the facts
 * (a readable rendering of WrappedData), writes ~150 words, and every number
 * in the reply is checked against those facts. A miss gets one retry that
 * names the offending numbers; a second miss falls back to a deterministic
 * template, so a story is always shown and never invents a figure.
 */
import { useOpenAi } from '../plan/openai'
import { logAiUsage } from '../../utils/log-ai-usage'
import { aiCostUsd, type TokenUsage } from '../../utils/ai-pricing'
import { budgetStatus, cheapModel } from '../coachAgent/budget'
import { isReasoningModel } from '../coachAgent/agent'
import { loadAiDataPolicy } from '../consent/garminAi'
import type { WrappedData } from '~~/shared/schemas/wrapped'

export type StoryResult = { text: string; model: string | null; costUsd: number | null; source: 'ai' | 'template' }

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const BUCKET_WORD = { early: 'early morning', morning: 'morning', lunch: 'lunchtime', afternoon: 'afternoon', evening: 'evening', night: 'late night' } as const
const WEEKDAY = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

function dayText(iso: string): string {
  const [, m, d] = iso.split('-')
  return `${Number(d)} ${MONTHS[Number(m) - 1]}`
}
function clock(sec: number): string {
  const s = Math.round(sec)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}` : `${m} min`
}

/** What the model sees: the facts in words, nothing else. */
export function storyFacts(d: WrappedData): Record<string, unknown> {
  const f: Record<string, unknown> = { year: d.year, activities: d.activityCount }
  if (d.totals) {
    f.totals = {
      hours: d.totals.hours,
      km: d.totals.km,
      sessions: d.totals.sessions,
      activeDays: d.totals.activeDays,
      climbedMetres: d.totals.elevationM,
      bySport: d.totals.bySport,
    }
  }
  if (d.biggestWeek) f.biggestWeek = { weekOf: dayText(d.biggestWeek.weekStart), hours: d.biggestWeek.hours, sessions: d.biggestWeek.sessions }
  if (d.longest) {
    f.longestDays = Object.fromEntries(
      Object.entries(d.longest).map(([k, v]) => [k, { km: v.distanceKm, time: clock(v.timeSec), on: dayText(v.date) }]),
    )
  }
  if (d.fitness) {
    f.fitness = {
      startedTheYearAtCtl: Math.round(d.fitness.startCtl),
      peakCtl: Math.round(d.fitness.peakCtl),
      peakOn: dayText(d.fitness.peakDate),
      endsTheYearAtCtl: Math.round(d.fitness.endCtl),
    }
  }
  if (d.prs) f.personalRecords = d.prs.map((p) => ({ what: p.label, value: p.valueText, on: dayText(p.date) }))
  if (d.races) f.races = d.races.map((r) => ({ name: r.name, on: dayText(r.date), distance: r.distance, finishTime: r.timeSec ? clock(r.timeSec) : null }))
  if (d.consistency) f.consistency = { weeksWith3PlusSessions: d.consistency.strongWeeks, ofWeeks: d.consistency.totalWeeks, longestRunOfSuchWeeks: d.consistency.longestStreakWeeks }
  if (d.rhythm) f.rhythm = { favouriteTime: BUCKET_WORD[d.rhythm.hourBucket], favouriteDay: WEEKDAY[d.rhythm.weekday] }
  return f
}

export const STORY_INSTRUCTIONS = `You are the athlete's triathlon coach writing the closing page of their year-in-sport recap.
Write 120 to 180 words in exactly three short paragraphs, in this order: how the year started, the big middle, where they are now.
Voice: second person ("you"), warm, specific, plain. No hype words (no "incredible", "amazing", "crushed", "beast"), no exclamation marks, no emojis, no medical or health claims, no advice.
Use only the facts you are given. Quote numbers exactly as given or rounded to a whole number; never compute new totals, percentages or differences. Do not mention a fact you were not given. If a fact is missing, leave it out. Output only the story text.`

// ─── Number check ────────────────────────────────────────────────────────────

const NUM = /\d[\d,]*(?:\.\d+)?/g

function numbersIn(text: string): number[] {
  return [...text.matchAll(NUM)].map((m) => Number(m[0].replace(/,/g, ''))).filter((n) => Number.isFinite(n))
}

/** Numbers in `story` that appear nowhere in the facts (rounded or truncated match). */
export function unsupportedNumbers(story: string, facts: unknown, year: number): number[] {
  const evidence = numbersIn(JSON.stringify(facts))
  const bad: number[] = []
  for (const n of numbersIn(story)) {
    if (n === year) continue
    const ok = evidence.some((e) =>
      Number.isInteger(n) ? Math.round(e) === n || Math.floor(e) === n : Math.abs(e - n) <= 0.051 || Math.round(e * 10) / 10 === n,
    )
    if (!ok && !bad.includes(n)) bad.push(n)
  }
  return bad
}

// ─── Template fallback ───────────────────────────────────────────────────────

const nf = (v: number) => Math.round(v).toLocaleString('en-US')

export function templateStory(d: WrappedData): string {
  const t = d.totals
  if (!t || d.early) {
    return t
      ? `Your season is just starting. So far you have logged ${d.activityCount} ${d.activityCount === 1 ? 'session' : 'sessions'} and ${t.hours} hours of training.\n\nEvery long year begins like this: a few sessions, a routine taking shape.\n\nKeep going, and this page fills up.`
      : 'Your season is just starting. Sync a few sessions and this page fills up with your year.'
  }
  const sports = (['swim', 'bike', 'run'] as const).filter((s) => t.bySport[s])
  const split = sports.map((s) => `${t.bySport[s]!.km} km of ${s === 'bike' ? 'riding' : s === 'run' ? 'running' : 'swimming'}`).join(', ')
  const p1 = `You trained on ${t.activeDays} days in ${d.year}, ${t.sessions} sessions and ${nf(t.hours)} hours in all.${split ? ` That is ${split}.` : ''}`
  const mid: string[] = []
  if (d.biggestWeek) mid.push(`Your biggest week, starting ${dayText(d.biggestWeek.weekStart)}, was ${d.biggestWeek.hours} hours over ${d.biggestWeek.sessions} sessions.`)
  if (d.races?.length) {
    const r = d.races[0]!
    mid.push(`${r.name} on ${dayText(r.date)} was ${d.races.length > 1 ? 'one of ' + d.races.length + ' races' : 'the race'} of the season.`)
  }
  if (d.consistency) mid.push(`${d.consistency.strongWeeks} of ${d.consistency.totalWeeks} weeks had three or more sessions.`)
  const p2 = mid.join(' ') || 'The middle of the year was steady work.'
  const p3 = d.fitness
    ? `Your fitness peaked at CTL ${Math.round(d.fitness.peakCtl)} on ${dayText(d.fitness.peakDate)}. You are at ${Math.round(d.fitness.endCtl)} now.`
    : 'That is the base you carry into next season.'
  return [p1, p2, p3].join('\n\n')
}

// ─── Generation ──────────────────────────────────────────────────────────────

function usageOf(resp: { usage?: { input_tokens: number; output_tokens: number; total_tokens: number; input_tokens_details?: { cached_tokens?: number }; output_tokens_details?: { reasoning_tokens?: number } } | null }): TokenUsage | null {
  const u = resp.usage
  return u
    ? {
        promptTokens: u.input_tokens,
        completionTokens: u.output_tokens,
        totalTokens: u.total_tokens,
        cachedTokens: u.input_tokens_details?.cached_tokens ?? null,
        reasoningTokens: u.output_tokens_details?.reasoning_tokens ?? null,
      }
    : null
}

export async function generateStory(userId: string, data: WrappedData): Promise<StoryResult> {
  const template = (): StoryResult => ({ text: templateStory(data), model: null, costUsd: null, source: 'template' })
  if (data.early || !data.totals || !process.env.OPENAI_API_KEY) return template()
  if ((await budgetStatus(userId)).overBudget) return template()
  // Garmin-primary athletes without AI consent get the template (Garmin agreement §15.10).
  if (!(await loadAiDataPolicy(userId)).aiAvailable) return template()

  const facts = storyFacts(data)
  const model = cheapModel()
  let cost = 0
  let problem: string | null = null
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const input =
        `Facts (JSON):\n${JSON.stringify(facts)}` +
        (problem ? `\n\nYour previous draft used numbers that are not in the facts: ${problem}. Rewrite it using only numbers from the facts, or no number at all.` : '')
      const resp = await useOpenAi().responses.create({
        model,
        instructions: STORY_INSTRUCTIONS,
        input,
        store: false,
        max_output_tokens: 3000,
        ...(isReasoningModel(model) ? { reasoning: { effort: 'low' as const } } : {}),
      })
      const usage = usageOf(resp)
      logAiUsage(userId, 'season_wrapped', model, usage)
      cost += aiCostUsd(model, usage) ?? 0
      const text = resp.output_text?.trim() ?? ''
      if (!text) continue
      const bad = unsupportedNumbers(text, facts, data.year)
      if (!bad.length) return { text, model, costUsd: Math.round(cost * 1e6) / 1e6, source: 'ai' }
      problem = bad.join(', ')
    }
  } catch (err) {
    console.error('[wrapped] story generation failed:', err instanceof Error ? err.message : err)
  }
  return { ...template(), model, costUsd: cost ? Math.round(cost * 1e6) / 1e6 : null }
}
