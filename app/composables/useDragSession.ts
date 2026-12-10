import { computed, onBeforeUnmount, ref, type Ref } from 'vue'
import type { ApiPlanSession } from '~~/shared/schemas/plan'
import {
  addDaysIso,
  dailyLoads,
  evaluateMove,
  projectFitness,
  STACKING_CODES,
  weekdayShort,
  type MoveEvaluation,
  type RuleIssue,
} from '~~/shared/planRules'

/**
 * Input-agnostic drag state for the week composer (PlanWeekBoard).
 *
 * Mouse (HTML5 DnD), touch (long-press pointer drag) and keyboard (M / arrows /
 * Enter / Esc) all drive the same tiny state machine:
 *
 *   idle ──pickUp──▶ dragging ──over(target)──▶ dragging (live preview)
 *                       │
 *                       ├─drop─▶ hard violation  → snap-back + toast   → idle
 *                       ├─drop─▶ only stacking    → commit + warn toast → idle
 *                       ├─drop─▶ other soft warnings → pendingConfirm   → confirm / cancel
 *                       └─drop─▶ clean            → commit              → idle
 *
 * Hard-day stacking (STACKING_CODES) doesn't ask first: the athlete decides,
 * and the toast names both sessions and days.
 *
 * Every preview number (day loads, TSB projection, warnings) is computed from
 * shared/planRules.ts — the same code the move endpoint validates with.
 */

export type DropTarget = { kind: 'day'; day: number } | { kind: 'prev' } | { kind: 'next' }
export type DragMode = 'mouse' | 'touch' | 'keyboard'

export type CommitPayload = {
  sessionId: number
  newDate: string
  /** ISO weekday 1–7 of `newDate`. */
  day: number
  crossWeek: boolean
  warnings: RuleIssue[]
}

export type UseDragSessionOptions = {
  weekStartDate: Ref<string>
  sessions: Ref<ApiPlanSession[]>
  neighborSessions: Ref<ApiPlanSession[]>
  seedLoad: Ref<{ ctl: number; atl: number } | null | undefined>
  /** Load per date that replaces the plan estimate in the form projection
   *  (actual load for past days, the outline target for an empty week). */
  loadOverrides?: Ref<Record<string, number> | null | undefined>
  planStartDate: Ref<string | undefined>
  planEndDate: Ref<string | undefined>
  isRaceWeek: Ref<boolean>
  todayIso: Ref<string>
  onCommit: (p: CommitPayload) => void
}

export function useDragSession(opts: UseDragSessionOptions) {
  const draggingId = ref<number | null>(null)
  const mode = ref<DragMode | null>(null)
  const target = ref<DropTarget | null>(null)
  /** Session id currently playing the snap-back animation. */
  const snapBackId = ref<number | null>(null)
  const toast = ref<{ message: string; tone: 'danger' | 'warn' } | null>(null)
  const pending = ref<(CommitPayload & { label: string }) | null>(null)
  /** aria-live text — rewritten on every meaningful state change. */
  const announcement = ref('')

  let toastTimer: ReturnType<typeof setTimeout> | null = null
  let snapTimer: ReturnType<typeof setTimeout> | null = null
  onBeforeUnmount(() => {
    if (toastTimer) clearTimeout(toastTimer)
    if (snapTimer) clearTimeout(snapTimer)
  })

  const allSessions = computed<ApiPlanSession[]>(() => {
    const seen = new Set<number>()
    const out: ApiPlanSession[] = []
    for (const s of [...opts.sessions.value, ...opts.neighborSessions.value]) {
      if (seen.has(s.id)) continue
      seen.add(s.id)
      out.push(s)
    }
    return out
  })

  const dragged = computed(() =>
    draggingId.value === null ? null : (allSessions.value.find((s) => s.id === draggingId.value) ?? null),
  )

  function dateForDay(day: number): string {
    return addDaysIso(opts.weekStartDate.value, day - 1)
  }

  const prevWeekStart = computed(() => addDaysIso(opts.weekStartDate.value, -7))
  const nextWeekStart = computed(() => addDaysIso(opts.weekStartDate.value, 7))
  const canPrev = computed(() => {
    const start = opts.planStartDate.value
    return !start || addDaysIso(opts.weekStartDate.value, -1) >= start
  })
  const canNext = computed(() => {
    const end = opts.planEndDate.value
    return !end || nextWeekStart.value <= end
  })

  /** Cross-week targets keep the weekday: Thu → Thu of the adjacent week. */
  function dateForTarget(t: DropTarget, s: ApiPlanSession): string {
    if (t.kind === 'day') return dateForDay(t.day)
    return addDaysIso(s.scheduledDate, t.kind === 'prev' ? -7 : 7)
  }

  const targetDate = computed(() => (target.value && dragged.value ? dateForTarget(target.value, dragged.value) : null))

  const evaluation = computed<MoveEvaluation | null>(() => {
    const s = dragged.value
    const t = target.value
    if (!s || !t || !targetDate.value || targetDate.value === s.scheduledDate) return null
    const crossWeek = t.kind !== 'day'
    return evaluateMove({
      sessions: allSessions.value,
      sessionId: s.id,
      newDate: targetDate.value,
      targetWeekStart: t.kind === 'prev' ? prevWeekStart.value : t.kind === 'next' ? nextWeekStart.value : opts.weekStartDate.value,
      planStartDate: opts.planStartDate.value,
      planEndDate: opts.planEndDate.value,
      // Race-week flag is only known for the visible week.
      isRaceWeek: crossWeek ? false : opts.isRaceWeek.value,
      todayIso: opts.todayIso.value,
    })
  })

  /** Sessions as they'd look after the drop (baseline when not over a target). */
  const previewSessions = computed<ApiPlanSession[]>(() => {
    const s = dragged.value
    const date = targetDate.value
    if (!s || !date) return opts.sessions.value
    return opts.sessions.value
      .map((x) => (x.id === s.id ? { ...x, scheduledDate: date } : x))
      .concat(opts.sessions.value.some((x) => x.id === s.id) ? [] : [{ ...s, scheduledDate: date }])
  })

  const baselineLoads = computed(() => dailyLoads(opts.sessions.value, opts.weekStartDate.value))
  const previewLoads = computed(() => dailyLoads(previewSessions.value, opts.weekStartDate.value))
  const withOverrides = (loads: { date: string; load: number }[]) => {
    const o = opts.loadOverrides?.value
    return o ? loads.map((l) => (o[l.date] != null ? { ...l, load: o[l.date]! } : l)) : loads
  }
  const baselineFitness = computed(() => projectFitness(withOverrides(baselineLoads.value), opts.seedLoad.value ?? undefined))
  const previewFitness = computed(() => projectFitness(withOverrides(previewLoads.value), opts.seedLoad.value ?? undefined))

  /* ─────────────── transitions ─────────────── */

  function sessionLabel(s: ApiPlanSession): string {
    return `${s.title} (${s.type})`
  }

  function targetLabel(t: DropTarget): string {
    if (t.kind === 'prev') return 'previous week'
    if (t.kind === 'next') return 'next week'
    return weekdayShortLong(dateForDay(t.day))
  }

  function pickUp(sessionId: number, m: DragMode) {
    pending.value = null
    draggingId.value = sessionId
    mode.value = m
    const s = dragged.value
    if (!s) return
    const fromDay = dayIndexInWeek(s.scheduledDate)
    target.value = m === 'keyboard' && fromDay ? { kind: 'day', day: fromDay } : null
    if (m === 'keyboard') {
      announce(
        `Picked up ${sessionLabel(s)} on ${weekdayShortLong(s.scheduledDate)}. Arrow keys choose a day, Enter drops, Escape cancels.`,
      )
    } else if (m === 'touch') {
      announce(`Picked up ${sessionLabel(s)}.`)
    }
  }

  function over(t: DropTarget | null) {
    if (t && t.kind === 'prev' && !canPrev.value) t = null
    if (t && t.kind === 'next' && !canNext.value) t = null
    if (sameTarget(t, target.value)) return
    target.value = t
    if (mode.value === 'keyboard' && t) announce(describeTarget(t))
  }

  function describeTarget(t: DropTarget): string {
    const ev = evaluation.value
    const base = `Over ${targetLabel(t)}.`
    if (!ev) return `${base} Original day.`
    if (ev.hard.length) return `${base} Blocked: ${ev.hard.map((i) => i.message).join('; ')}.`
    if (ev.soft.length) return `${base} Warning: ${ev.soft.map((i) => i.message).join('; ')}.`
    return `${base} No conflicts.`
  }

  function cancel(announceIt = true) {
    if (announceIt && draggingId.value !== null && mode.value === 'keyboard') announce('Move cancelled.')
    draggingId.value = null
    mode.value = null
    target.value = null
  }

  /** Attempt to drop on the current target. Returns the outcome so the caller
   *  can animate (touch clone snap-back etc.). */
  function drop(): 'none' | 'rejected' | 'confirm' | 'committed' {
    const s = dragged.value
    const t = target.value
    const date = targetDate.value
    const ev = evaluation.value
    if (!s || !t || !date || date === s.scheduledDate || !ev) {
      cancel(false)
      return 'none'
    }
    const payload: CommitPayload = {
      sessionId: s.id,
      newDate: date,
      day: dayIndexOfDate(date),
      crossWeek: t.kind !== 'day',
      warnings: ev.soft,
    }
    if (!ev.ok) {
      const reason = ev.hard.map((i) => i.message).join(' · ')
      snapBack(s.id)
      showToast(`Can't move ${s.title}: ${reason}`, 'danger')
      announce(`Move blocked: ${reason}. ${s.title} stays on ${weekdayShortLong(s.scheduledDate)}.`)
      cancel(false)
      return 'rejected'
    }
    if (ev.soft.length && ev.soft.every((i) => STACKING_CODES.has(i.code))) {
      const note = ev.soft.map((i) => i.message).join(' · ')
      commit(payload)
      showToast(note, 'warn')
      announce(`Moved ${s.title} to ${targetLabel(t)}. ${note}.`)
      cancel(false)
      return 'committed'
    }
    if (ev.soft.length) {
      pending.value = { ...payload, label: targetLabel(t) }
      announce(
        `${ev.soft.map((i) => i.message).join('; ')}. Confirm moving ${s.title} to ${targetLabel(t)}?`,
      )
      // Keep the ghost visible in the target while the confirm is open.
      return 'confirm'
    }
    commit(payload)
    announce(`Moved ${s.title} to ${targetLabel(t)}.`)
    cancel(false)
    return 'committed'
  }

  function confirmPending() {
    const p = pending.value
    if (!p) return
    pending.value = null
    commit(p)
    announce(`Moved to ${p.label}.`)
    cancel(false)
  }

  function cancelPending() {
    const id = pending.value?.sessionId ?? null
    pending.value = null
    if (id !== null) snapBack(id)
    announce('Move cancelled.')
    cancel(false)
  }

  function commit(p: CommitPayload) {
    opts.onCommit(p)
  }

  function snapBack(id: number) {
    snapBackId.value = id
    if (snapTimer) clearTimeout(snapTimer)
    snapTimer = setTimeout(() => (snapBackId.value = null), 520)
  }

  function showToast(message: string, tone: 'danger' | 'warn') {
    toast.value = { message, tone }
    if (toastTimer) clearTimeout(toastTimer)
    // A warning is information to act on: keep it up long enough to read.
    toastTimer = setTimeout(() => (toast.value = null), tone === 'warn' ? 9000 : 4500)
  }

  function dismissToast() {
    if (toastTimer) clearTimeout(toastTimer)
    toast.value = null
  }

  function announce(text: string) {
    // Same text twice in a row wouldn't be re-read; nudge with a zero-width
    // space so screen readers announce repeated warnings.
    announcement.value = announcement.value === text ? `${text}\u200b` : text
  }

  /* ─────────────── helpers ─────────────── */

  function dayIndexInWeek(iso: string): number | null {
    for (let d = 1; d <= 7; d += 1) if (dateForDay(d) === iso) return d
    return null
  }
  function dayIndexOfDate(iso: string): number {
    const js = new Date(`${iso}T00:00:00Z`).getUTCDay()
    return js === 0 ? 7 : js
  }

  /** Issues anchored to a given week column (for inline rendering). */
  function issuesForDay(day: number): RuleIssue[] {
    const ev = evaluation.value
    const t = target.value
    if (!ev || !t || t.kind !== 'day' || t.day !== day) return []
    return [...ev.hard, ...ev.soft]
  }

  return {
    // state
    draggingId,
    mode,
    target,
    targetDate,
    dragged,
    evaluation,
    snapBackId,
    toast,
    pending,
    announcement,
    canPrev,
    canNext,
    // preview
    previewSessions,
    baselineLoads,
    previewLoads,
    baselineFitness,
    previewFitness,
    // transitions
    pickUp,
    over,
    drop,
    cancel,
    confirmPending,
    cancelPending,
    showToast,
    dismissToast,
    // helpers
    dateForDay,
    dayIndexInWeek,
    issuesForDay,
  }
}

function sameTarget(a: DropTarget | null, b: DropTarget | null): boolean {
  if (a === b) return true
  if (!a || !b || a.kind !== b.kind) return false
  return a.kind === 'day' && b.kind === 'day' ? a.day === b.day : true
}

const WEEKDAY_LONG: Record<string, string> = {
  Mon: 'Monday',
  Tue: 'Tuesday',
  Wed: 'Wednesday',
  Thu: 'Thursday',
  Fri: 'Friday',
  Sat: 'Saturday',
  Sun: 'Sunday',
}
function weekdayShortLong(iso: string): string {
  return WEEKDAY_LONG[weekdayShort(iso)] ?? iso
}
