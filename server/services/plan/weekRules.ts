import {
  classifyIntensity,
  detectStacking,
  durationCapViolation,
  MAX_HARD_DAYS_PER_WEEK,
  MAX_SESSIONS_PER_DAY,
  sessionLoad,
  type RuleSession,
} from '~~/shared/planRules'
import type { PlanSessionType } from '~~/shared/schemas/plan'
import { addDays, weekday } from '../coachTools/format'

/**
 * The plan rules (shared/planRules.ts) applied to a whole proposed week:
 * hard sessions stacked on a day or on consecutive days, too many hard days,
 * crowded days, session caps. Used by the coach's propose_week tool and the
 * weekly fill, so both judge a week the same way.
 */

export type WeekRuleInput = {
  date: string
  type: PlanSessionType
  title: string
  durationMin: number
  /** The author's own label wins over text classification. */
  intensity: 'rest' | 'recovery' | 'easy' | 'moderate' | 'hard'
  description?: string | null
  workoutText?: string | null
}

export type WeekRuleIssue = { severity: 'hard' | 'soft'; message: string }

export type WeekRuleResult = {
  issues: WeekRuleIssue[]
  minutes: number
  estLoad: number
  hardDays: number
  byDay: string[]
}

const INTENSITY_WORD = { rest: '', recovery: '', easy: '', moderate: 'steady', hard: 'hard' } as const

/**
 * `labelOnly`: classify each session by its `intensity` alone, not by the
 * words in its title/description ("VO2-style, moderated" is not hard). Use it
 * when the intensity was measured from the workout targets.
 */
export function evaluateWeek(weekOf: string, sessions: WeekRuleInput[], opts: { labelOnly?: boolean } = {}): WeekRuleResult {
  const rules: RuleSession[] = sessions.map((s, i) => ({
    id: i + 1,
    type: s.type,
    title: opts.labelOnly ? '' : s.title,
    // The rules classify from text; the author's own intensity label must win.
    description: opts.labelOnly
      ? INTENSITY_WORD[s.intensity]
      : [INTENSITY_WORD[s.intensity], s.description, s.workoutText].filter(Boolean).join('\n'),
    durationMin: s.durationMin,
    scheduledDate: s.date,
  }))
  // The author's label decides easy/rest/hard; text classification only for
  // 'moderate' ("no hard climbing" in an easy ride's notes is not a hard day).
  const hard = rules.map((s, i) => {
    const label = sessions[i]!.intensity
    return label === 'hard' || (label === 'moderate' && classifyIntensity(s) === 'hard')
  })
  const hardDates = rules.filter((_, i) => hard[i]).map((s) => s.scheduledDate)
  const issues: WeekRuleIssue[] = detectStacking([], hardDates).map((i) => ({ severity: 'hard' as const, message: i.message }))
  const hardDays = new Set(hardDates).size
  if (hardDays > MAX_HARD_DAYS_PER_WEEK) issues.push({ severity: 'hard', message: `${hardDays} hard days (max ${MAX_HARD_DAYS_PER_WEEK}).` })
  const perDay = new Map<string, number>()
  for (const s of rules) if (s.type !== 'rest') perDay.set(s.scheduledDate, (perDay.get(s.scheduledDate) ?? 0) + 1)
  for (const [d, c] of perDay) if (c > MAX_SESSIONS_PER_DAY) issues.push({ severity: 'soft', message: `${c} sessions on ${d}.` })
  for (const s of rules) {
    const cap = durationCapViolation(s.type, s.durationMin ?? 0)
    if (cap) issues.push({ severity: 'soft', message: `${s.scheduledDate}: ${cap}` })
  }
  return {
    issues,
    minutes: rules.reduce((a, s) => a + (s.durationMin ?? 0), 0),
    estLoad: rules.reduce((a, s) => a + sessionLoad(s), 0),
    hardDays,
    byDay: Array.from({ length: 7 }, (_, i) => {
      const d = addDays(weekOf, i)
      const ss = rules.map((s, i) => ({ s, isHard: hard[i] })).filter(({ s }) => s.scheduledDate === d)
      return `${weekday(d)} ${ss.map(({ s, isHard }) => `${s.type} ${s.durationMin}'${isHard ? ' HARD' : ''}`).join(' + ') || 'rest'}`
    }),
  }
}
