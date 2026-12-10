import {
  classifyIntensity,
  detectStacking,
  durationCapViolation,
  MAX_HARD_DAYS_PER_WEEK,
  MAX_SESSIONS_PER_DAY,
  sessionLoad,
  type Intensity,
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

/**
 * The author's label decides easy/rest/hard. 'moderate' is a floor: the
 * workout (or, without one, the title) can still make it hard, unless
 * `labelOnly`. The description never counts ("no hard climbing" in an easy
 * ride's notes is not a hard day).
 *
 * `labelOnly`: classify each session by its `intensity` alone, not by its
 * title or workout ("VO2-style, moderated" is not hard). Use it when the
 * intensity was measured from the workout targets.
 */
export function evaluateWeek(weekOf: string, sessions: WeekRuleInput[], opts: { labelOnly?: boolean } = {}): WeekRuleResult {
  const rules: RuleSession[] = sessions.map((s, i) => {
    const rule: RuleSession = {
      id: i + 1,
      type: s.type,
      title: s.title,
      description: s.description,
      durationMin: s.durationMin,
      target: s.workoutText ? { workoutText: s.workoutText } : null,
      scheduledDate: s.date,
    }
    let label: Intensity
    if (s.intensity === 'hard') label = 'hard'
    else if (s.intensity === 'moderate') label = !opts.labelOnly && classifyIntensity(rule) === 'hard' ? 'hard' : 'moderate'
    else label = 'easy'
    return { ...rule, intensityLabel: label }
  })
  const hard = rules.map((s) => s.type !== 'rest' && s.intensityLabel === 'hard')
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
