import { MAX_HARD_DAYS_PER_WEEK } from '~~/shared/planRules'
import type { FatigueStatus, SessionCategory, WeeklyReviewMetrics } from '../review/types'

/**
 * Sunday re-plan: turn how last week went into (a) the free-text `context`
 * the week fill model reads and (b) 2–4 plain "why" lines for the email and
 * the banner on the Plan page.
 *
 * `buildSundayContext` is pure and deterministic: same input, same text. All
 * thresholds come from the weekly review (compliance, RPE mismatches, fatigue
 * status); the only numbers added here are the 70% / 90% compliance bands from
 * docs/plans/sunday-replan.md. The DB loading is in `./sundayReplan.ts`.
 */

/** A debrief the athlete answered ("how did it feel?"). */
export type SundayDebrief = {
  date: string
  sport: string | null
  rpe: number | null
  note: string | null
}

/** An active notebook note that touches next week. */
export type SundayNote = {
  kind: string
  title: string
  body: string
  expiresAt: string | null
}

export type SundayInput = {
  /** Plan week that just ended, and the one being drafted. */
  reviewWeek: number
  nextWeek: number
  /** Monday and Sunday of the week being drafted. */
  nextWeekStart: string
  nextWeekEnd: string
  /** The just-ended week's review; null when there is none (nothing planned or no data). */
  review: Pick<WeeklyReviewMetrics, 'volume' | 'sessions' | 'rpe' | 'fatigue' | 'intensity'> | null
  debriefs: SundayDebrief[]
  notes: SundayNote[]
}

export type SundayContext = { context: string; why: string[] }

const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function dayName(iso: string): string {
  return DAY[new Date(`${iso}T00:00:00Z`).getUTCDay()]!
}

function shortDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`)
  return `${d.getUTCDate()} ${MONTH[d.getUTCMonth()]}`
}

/** 552 min → "9 h 12". */
export function fmtDuration(min: number): string {
  const m = Math.round(min)
  const h = Math.floor(m / 60)
  const r = m % 60
  if (h === 0) return `${r} min`
  return r === 0 ? `${h} h` : `${h} h ${String(r).padStart(2, '0')}`
}

function joinList(items: string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

function lowerFirst(s: string): string {
  return s ? s[0]!.toLowerCase() + s.slice(1) : s
}

function clip(s: string, n: number): string {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t
}

const CATEGORY_WORD: Partial<Record<SessionCategory, string>> = {
  long: 'long session',
  intensity: 'intervals',
  brick: 'brick',
  test: 'test',
}

/** "Thursday's intervals": the day and what it was, for the athlete. */
function missedLabel(s: { date: string; title: string; category: SessionCategory }): string {
  return `${dayName(s.date)} ${lowerFirst(s.title)}`.trim()
}

const FATIGUED: FatigueStatus[] = ['overreaching', 'fatigued']

export function buildSundayContext(input: SundayInput): SundayContext {
  const { review } = input
  const ctx: string[] = []
  const guidance: string[] = []
  const why: string[] = []

  /* ── Last week in numbers ── */
  let compliance: number | null = null
  let planned = 0
  let actual = 0
  if (review) {
    planned = review.volume.plannedDueMin
    actual = review.volume.actualMin
    compliance = planned > 0 ? Math.round((actual / planned) * 100) : null
  }
  const hasWeek = !!review && (planned > 0 || actual > 0)

  const missedKey = (review?.sessions ?? []).filter((s) => s.isKey && s.status === 'missed')
  const easyTooHard = (review?.rpe.mismatches ?? []).filter((m) => m.kind === 'easy_too_hard')
  const fatigueStatus = review?.fatigue.status ?? 'unknown'
  const fatigued = FATIGUED.includes(fatigueStatus)
  const creep = (review?.intensity.easyCreepSessions ?? 0) > 0

  if (hasWeek) {
    if (planned > 0) {
      ctx.push(`Last week: ${fmtDuration(actual)} of ${fmtDuration(planned)} planned (${compliance}%).`)
    } else {
      ctx.push(`Last week: ${fmtDuration(actual)} trained, nothing was planned.`)
    }
    if (missedKey.length) ctx.push(`Missed: ${joinList(missedKey.map(missedLabel))}.`)
  }

  /* ── How it felt: easy sessions that were too hard, plus the athlete's own words ── */
  for (const m of easyTooHard.slice(0, 2)) {
    ctx.push(`${m.title} felt RPE ${m.actualRpe} (planned easy).`)
  }
  const mismatchDates = new Set(easyTooHard.map((m) => m.date))
  const felt = input.debriefs
    .filter((d) => !mismatchDates.has(d.date))
    .filter((d) => (d.rpe !== null && d.rpe >= 8) || (d.note && d.note.trim()))
    .slice(0, 3)
  for (const d of felt) {
    const sport = d.sport ? ` ${d.sport.toLowerCase()}` : ''
    const parts = [d.rpe !== null ? `RPE ${d.rpe}` : null, d.note?.trim() ? `"${clip(d.note, 80)}"` : null].filter(Boolean)
    ctx.push(`Athlete feedback, ${dayName(d.date)}${sport}: ${parts.join(', ')}.`)
  }
  if (fatigued) ctx.push(`Fatigue status: ${fatigueStatus}.`)

  /* ── Notebook notes that touch next week ── */
  const notes = input.notes.slice(0, 5)
  if (notes.length) {
    const lines = notes.map((n) => {
      const until = n.expiresAt ? ` (until ${n.expiresAt})` : ''
      const body = n.body.trim() ? `: ${clip(n.body, 160)}` : ''
      return `${n.title}${until}${body}`
    })
    ctx.push(`Athlete notes: ${lines.join('; ')}.`)
  }

  /* ── Guidance for the fill ── */
  if (hasWeek && planned > 0 && compliance !== null) {
    if (compliance < 70) {
      guidance.push(`Hold next week's load at last week's actual (${fmtDuration(actual)}), not the outline.`)
    } else if (compliance < 90) {
      guidance.push(`Keep next week's load near last week's actual, no more than +10%.`)
    }
  }
  if (missedKey.length) {
    guidance.push(
      `A missed key session may come back only if it fits the hard-day rules (at most ${MAX_HARD_DAYS_PER_WEEK} hard days, never on consecutive days); do not stack it.`,
    )
  }
  if (fatigued || easyTooHard.length || creep) {
    guidance.push('Cut intensity, keep volume. Keep easy days easy and move intensity away from the day after the long run.')
  }
  if (notes.length) guidance.push('Respect the notes above; they override the outline.')
  if (guidance.length) ctx.push(guidance.join(' '))

  /* ── Why lines (athlete-facing) ── */
  if (hasWeek && planned > 0 && compliance !== null) {
    if (missedKey.length) {
      const first = missedKey[0]!
      why.push(
        `You did ${compliance}% of last week, missing ${dayName(first.date)}'s ${CATEGORY_WORD[first.category] ?? lowerFirst(first.title)}${missedKey.length > 1 ? ` and ${missedKey.length - 1} more key session${missedKey.length > 2 ? 's' : ''}` : ''}.`,
      )
    } else if (compliance >= 90) {
      why.push(`You did ${compliance}% of last week's plan, so next week builds on it.`)
    } else {
      why.push(`You did ${compliance}% of last week, so next week starts from what you actually did.`)
    }
  } else if (hasWeek) {
    why.push(`You trained ${fmtDuration(actual)} last week.`)
  }

  for (const n of notes.slice(0, 2)) {
    const until = n.expiresAt ? ` until ${shortDate(n.expiresAt)}` : ''
    why.push(`Your note "${clip(n.title, 50)}" runs${until || ' this week'}, so next week works around it.`)
  }

  if (easyTooHard.length) {
    const m = easyTooHard[0]!
    why.push(`Your ${lowerFirst(clip(m.title, 40))} felt harder than planned, so easy days stay easy.`)
  } else if (fatigued) {
    why.push('You are carrying a lot of fatigue, so next week cuts intensity and keeps the time.')
  } else if (creep) {
    why.push('Some easy sessions ran too hard, so next week keeps easy days easy.')
  } else if (felt.length && felt[0]!.note) {
    why.push(`You told us: "${clip(felt[0]!.note!, 70)}".`)
  }

  if (!why.length) why.push("Here's next week as planned.")

  if (!ctx.length) {
    ctx.push('No data from last week. Plan next week as outlined.')
  }
  return { context: ctx.join(' '), why: why.slice(0, 4) }
}

/* ── Open drafts for the week being drafted ── */

/** An open `plan_week_drafts` row for next week, as the Sunday run sees it. */
export type OpenWeekDraft = {
  id: number
  /** 'week': a whole week (draft_week, week fill, an earlier Sunday run). 'edit': one session change (draft_session_edit). */
  kind: 'week' | 'edit'
  createdAt: string
  sessions: Array<{ date: string; type: string; title: string; durationMin: number; workoutText: string | null }>
}

/**
 * Only a whole-week draft means "next week is already waiting" (and is never
 * replaced). Session edits are not a week: the Sunday run still drafts the
 * week and folds them in (`foldPendingEdits`).
 */
export function splitOpenDrafts<T extends Pick<OpenWeekDraft, 'kind' | 'createdAt'>>(drafts: T[]): { week: T | null; edits: T[] } {
  const newest = [...drafts].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return { week: newest.find((d) => d.kind === 'week') ?? null, edits: newest.filter((d) => d.kind === 'edit').reverse() }
}

/**
 * Pending session edits go into the fill as the athlete's own word (first, so the
 * fill's 2000-character cap never cuts them), and the athlete is told the new
 * draft replaces them: saving a week draft retires every open draft for that
 * week (`saveDraft`), and accepting one would retire them anyway.
 */
export function foldPendingEdits(built: SundayContext, edits: OpenWeekDraft[]): SundayContext {
  const sessions = edits.flatMap((e) => e.sessions).slice(0, 4)
  if (!sessions.length) return built
  const lines = sessions.map((s) => {
    const text = s.workoutText?.trim() ? `: ${clip(s.workoutText, 160)}` : ''
    return `${dayName(s.date)} ${s.date} ${s.type} "${clip(s.title, 60)}" ${Math.round(s.durationMin)} min${text}`
  })
  const context =
    `Session changes the athlete already asked for but has not accepted yet; keep them as written on their day unless they break the hard-day rules: ${lines.join('; ')}. ` +
    built.context
  const first = sessions[0]!
  const more = sessions.length > 1 ? ` and ${sessions.length - 1} more` : ''
  const line = `Your pending change to “${clip(first.title, 40)}” (${dayName(first.date).slice(0, 3)} ${shortDate(first.date)})${more} went into this draft, which replaces ${more ? 'them' : 'it'}. Check ${more ? 'those days' : 'that day'} before you accept.`
  return { context, why: [line, ...built.why].slice(0, 4) }
}
