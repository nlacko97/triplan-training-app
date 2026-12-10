<script setup lang="ts">
/**
 * Week board — the calendar-at-a-glance the plan was missing. A 7-column
 * Mon–Sun grid rendering every session as a compact card, with completion
 * state, today highlight, and focus selection. The focused day expands into the
 * full DayDetail panel below; this view answers "what's my whole week?".
 *
 * It doubles as the *week composer*: sessions can be rescheduled with live
 * load physics —
 *   - mouse: native HTML5 drag & drop
 *   - touch: long-press a card to pick it up, drag, release (pointer events)
 *   - keyboard: focus a card, press M, arrows choose a day, Enter drops, Esc cancels
 * While dragging, the target column shows a ghost card + inline rule warnings,
 * every day's load bar and the TSB strip above re-project, and edge zones allow
 * moving to the same weekday of the previous / next week. Rules come from
 * shared/planRules.ts (same code the move endpoint validates with): HARD
 * violations snap back with a toast; hard-day stacking moves and then shows a
 * warning toast naming both sessions; other SOFT warnings ask for confirmation.
 *
 * Events:
 *   - `focus(dayOfWeek)`                 – a day was clicked / activated
 *   - `move(sessionId, newDate, day)`    – within-week reschedule (day = ISO 1–7)
 *   - `moveAcrossWeek(sessionId, newDate)` – dropped on the ‹ prev / next › week
 *     zone; `newDate` is the same weekday in the adjacent week. The page should
 *     PUT /api/plan/sessions/:id/move (same endpoint) and refresh both weeks.
 *
 * Scrolls horizontally on narrow screens; full grid from md up.
 */
import { sessionLogKey, type ApiPlanSession, type ApiSessionLogEntry } from '~~/shared/schemas/plan'
import { isHighIntensity, type RuleIssue } from '~~/shared/planRules'
import { useDragSession, type DropTarget } from '~/composables/useDragSession'
import { VERDICT, type Verdict } from '~/utils/plan-outcome'
import { RACE_FLAG_ICON, type DayRace } from '~/utils/races'

/** A synced workout no session claimed (the weekly review's extras). */
type BoardExtra = { workoutId: string; date: string; sport: string; title: string; durationMin: number }

const props = withDefaults(
  defineProps<{
    weekStartDate: string
    sessions: ApiPlanSession[]
    logs: Record<string, ApiSessionLogEntry>
    focusedDay: number
    /** CTL/ATL at the start of this week (morning of Monday). Seeds the TSB
     *  projection; when absent the projection starts from 0. */
    seedLoad?: { ctl: number; atl: number } | null
    /** Convenience alternative to `seedLoad` (used when both are given). */
    startCtl?: number
    startAtl?: number
    /** Sessions of the previous + next week. Enables Sun↔Mon adjacency checks
     *  and rule checks on cross-week drops. */
    neighborSessions?: ApiPlanSession[]
    /** Plan bounds — gate the ‹ prev / next › zones and out-of-plan drops. */
    planStartDate?: string
    planEndDate?: string
    /** This week contains a race (race-week move warning). */
    isRaceWeek?: boolean
    /** Show the cross-week edge zones while dragging. */
    allowCrossWeek?: boolean
    /** How each session went (by session id); colours the done marker. */
    verdicts?: Record<number, Verdict>
    /** Unplanned workouts, shown as dashed chips on their day. */
    extras?: BoardExtra[]
    /** Races on this week's days (a race card at the top of the day). */
    races?: DayRace[]
    /** Per-day load that replaces the plan estimate in the form strip
     *  (actual for past days, outline target for an empty week). */
    loadOverrides?: Record<string, number> | null
    /** What the form strip starts from (labels it). */
    formBasis?: 'actual' | 'projected' | null
    /** The outline's weekly target as load, when the week has no sessions. */
    outlineLoad?: number | null
  }>(),
  {
    seedLoad: null,
    startCtl: undefined,
    startAtl: undefined,
    neighborSessions: () => [],
    planStartDate: undefined,
    planEndDate: undefined,
    isRaceWeek: false,
    allowCrossWeek: true,
    verdicts: () => ({}),
    extras: () => [],
    races: () => [],
    loadOverrides: null,
    formBasis: null,
    outlineLoad: null,
  },
)
const emit = defineEmits<{
  focus: [dayOfWeek: number]
  move: [sessionId: number, newDate: string, day: number]
  moveAcrossWeek: [sessionId: number, newDate: string]
}>()

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const todayIso = computed(() => localTodayIso())

const effectiveSeed = computed(() =>
  props.startCtl != null || props.startAtl != null
    ? { ctl: props.startCtl ?? 0, atl: props.startAtl ?? 0 }
    : props.seedLoad,
)

const drag = useDragSession({
  weekStartDate: toRef(props, 'weekStartDate'),
  sessions: toRef(props, 'sessions'),
  neighborSessions: toRef(props, 'neighborSessions'),
  seedLoad: effectiveSeed,
  loadOverrides: toRef(props, 'loadOverrides'),
  planStartDate: toRef(props, 'planStartDate'),
  planEndDate: toRef(props, 'planEndDate'),
  isRaceWeek: toRef(props, 'isRaceWeek'),
  todayIso,
  onCommit: (p) => {
    if (p.crossWeek) emit('moveAcrossWeek', p.sessionId, p.newDate)
    else emit('move', p.sessionId, p.newDate, p.day)
    if (drag.mode.value === 'keyboard') refocusCard(p.sessionId)
  },
})

const dragging = computed(() => drag.draggingId.value !== null)
const showEdges = computed(() => props.allowCrossWeek && dragging.value)

function fmtMin(min: number | null): string {
  if (!min) return ''
  if (min >= 60) {
    const h = Math.floor(min / 60)
    const m = min % 60
    return m === 0 ? `${h}h` : `${h}h${m}`
  }
  return `${min}m`
}

function fmtDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`)
  return `${DAY_NAMES[(d.getUTCDay() + 6) % 7]} ${d.getUTCDate()}`
}

/* ─────────────── columns ─────────────── */

const days = computed(() => {
  const isoByDay = DAY_NAMES.map((_, idx) => drag.dateForDay(idx + 1))
  const inWeek = new Set(isoByDay)
  const preview = drag.previewLoads.value
  const baseline = drag.baselineLoads.value
  const maxLoad = Math.max(1, ...preview.map((p) => p.load), ...baseline.map((p) => p.load))
  const tgt = drag.target.value
  const ghost = drag.dragged.value

  return DAY_NAMES.map((label, idx) => {
    const iso = isoByDay[idx]!
    const day = idx + 1
    // Bucket by scheduled date; a session moved out of this week (cross-week
    // plan override still grouped here by weekNumber) stays in its weekday
    // column with a "→ date" marker so it never silently disappears.
    const sessions = props.sessions
      .filter((s) => s.type !== 'rest' && (inWeek.has(s.scheduledDate) ? s.scheduledDate === iso : s.dayOfWeek === day))
      .sort((a, b) => a.sessionKey.localeCompare(b.sessionKey))
      .map((s) => {
        const log = props.logs[sessionLogKey(s.sessionKey, s.weekNumber)]
        const verdict = props.verdicts[s.id] ?? (log?.status === 'completed' ? 'hit' : log?.status === 'skipped' ? 'skipped' : 'pending')
        return {
          ...s,
          verdict,
          done: verdict === 'hit' || verdict === 'over' || verdict === 'under',
          skipped: verdict === 'skipped',
          missed: verdict === 'missed',
          color: sportColor(s.type),
          hard: isHighIntensity(s),
          movedTo: inWeek.has(s.scheduledDate) ? null : s.scheduledDate,
        }
      })
    const p = preview[idx]!
    const b = baseline[idx]!
    const isTarget = tgt?.kind === 'day' && tgt.day === day
    const issues = drag.issuesForDay(day)
    return {
      day,
      label,
      iso,
      dateNum: Number(iso.slice(8, 10)),
      sessions,
      extras: props.extras.filter((e) => e.date === iso),
      races: props.races.filter((r) => r.date === iso),
      minutes: p.minutes,
      load: p.load,
      loadDelta: p.load - b.load,
      minutesDelta: p.minutes - b.minutes,
      loadPct: Math.round((p.load / maxLoad) * 100),
      basePct: Math.round((b.load / maxLoad) * 100),
      isToday: iso === todayIso.value,
      isTarget,
      ghost: isTarget && ghost && ghost.scheduledDate !== iso ? ghost : null,
      issues,
      severity: issues.some((i) => i.severity === 'hard') ? 'hard' : issues.length ? 'soft' : isTarget ? 'ok' : null,
    }
  })
})

function columnClass(d: (typeof days.value)[number]): string[] {
  if (d.severity === 'hard') return ['border-danger', 'ring-2', 'ring-danger/30', 'bg-danger-soft/40']
  if (d.severity === 'soft') return ['border-warn', 'ring-2', 'ring-warn/30', 'bg-warn-soft/40']
  if (d.severity === 'ok') return ['border-accent', 'ring-2', 'ring-accent/30', 'bg-accent-soft/50']
  const race = d.races.length > 0
  const base =
    d.day === props.focusedDay
      ? ['border-ink', 'shadow-soft', race ? 'bg-accent-soft' : 'bg-card']
      : race
        ? ['border-accent', 'bg-accent-soft/70', 'hover:border-ink/50']
        : ['border-line', 'bg-card/70', 'hover:border-ink/50']
  if (d.isToday && d.day !== props.focusedDay) base.push('border-accent/60')
  return base
}

function issueClass(i: RuleIssue): string {
  return i.severity === 'hard' ? 'text-danger bg-danger-soft border-danger/40' : 'text-warn bg-warn-soft border-warn/40'
}

const edgeIssues = computed(() => {
  const t = drag.target.value
  const ev = drag.evaluation.value
  if (!t || t.kind === 'day' || !ev) return { kind: null as null | 'prev' | 'next', issues: [] as RuleIssue[] }
  return { kind: t.kind, issues: [...ev.hard, ...ev.soft] }
})
function edgeClass(kind: 'prev' | 'next'): string {
  const enabled = kind === 'prev' ? drag.canPrev.value : drag.canNext.value
  if (!enabled) return 'border-line text-mute-2 opacity-50 cursor-not-allowed'
  if (edgeIssues.value.kind !== kind) return 'border-dashed border-ink/40 text-mute hover:border-ink'
  const sev = edgeIssues.value.issues.some((i) => i.severity === 'hard') ? 'hard' : edgeIssues.value.issues.length ? 'soft' : 'ok'
  if (sev === 'hard') return 'border-danger bg-danger-soft text-danger'
  if (sev === 'soft') return 'border-warn bg-warn-soft text-warn'
  return 'border-accent bg-accent-soft text-accent'
}

/* ─────────────── mouse: HTML5 DnD ─────────────── */

const touchPointerActive = ref(false)

function onDragStart(sessionId: number, ev: DragEvent) {
  if (touchPointerActive.value) {
    // Touch long-press is handled by the pointer path below.
    ev.preventDefault()
    return
  }
  drag.pickUp(sessionId, 'mouse')
  if (ev.dataTransfer) {
    ev.dataTransfer.effectAllowed = 'move'
    ev.dataTransfer.setData('text/plain', String(sessionId))
  }
}
function onDragEnd() {
  if (drag.pending.value) return // confirm affordance keeps the ghost alive
  drag.cancel(false)
}
function onDragOver(t: DropTarget, ev: DragEvent) {
  if (drag.mode.value !== 'mouse') return
  ev.preventDefault()
  drag.over(t)
  if (ev.dataTransfer) {
    const ev2 = drag.evaluation.value
    ev.dataTransfer.dropEffect = ev2 && !ev2.ok ? 'none' : 'move'
  }
}
function onDragLeave(ev: DragEvent) {
  if (drag.mode.value !== 'mouse') return
  const cur = ev.currentTarget as Node | null
  const rel = ev.relatedTarget as Node | null
  if (cur && rel && cur.contains(rel)) return
  drag.over(null)
}
function onDrop(t: DropTarget, ev: DragEvent) {
  if (drag.mode.value !== 'mouse') return
  ev.preventDefault()
  drag.over(t)
  afterDrop(drag.drop())
}

/* ─────────────── touch: long-press pointer drag ─────────────── */

const LONG_PRESS_MS = 380
const MOVE_TOLERANCE_PX = 10

type Float = {
  id: number
  title: string
  type: string
  color: string
  durationMin: number | null
  width: number
  x: number
  y: number
  offsetX: number
  offsetY: number
  originX: number
  originY: number
  returning: boolean
}
const float = ref<Float | null>(null)
let pressTimer: ReturnType<typeof setTimeout> | null = null
let pressStart: { x: number; y: number; id: number; el: HTMLElement; pointerId: number } | null = null

function preventTouchScroll(e: TouchEvent) {
  if (float.value) e.preventDefault()
}

function onPointerDown(sessionId: number, ev: PointerEvent) {
  if (ev.pointerType === 'mouse') return
  touchPointerActive.value = true
  pressStart = { x: ev.clientX, y: ev.clientY, id: sessionId, el: ev.currentTarget as HTMLElement, pointerId: ev.pointerId }
  clearPress()
  pressTimer = setTimeout(activateTouchDrag, LONG_PRESS_MS)
  window.addEventListener('pointermove', onPointerMove, { passive: true })
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerCancel)
}

function activateTouchDrag() {
  pressTimer = null
  const p = pressStart
  if (!p) return
  const s = props.sessions.find((x) => x.id === p.id)
  if (!s) return
  const rect = p.el.getBoundingClientRect()
  float.value = {
    id: s.id,
    title: s.title,
    type: s.type,
    color: sportColor(s.type),
    durationMin: s.durationMin,
    width: rect.width,
    x: p.x,
    y: p.y,
    offsetX: p.x - rect.left,
    offsetY: p.y - rect.top,
    originX: rect.left,
    originY: rect.top,
    returning: false,
  }
  try {
    p.el.setPointerCapture?.(p.pointerId)
  } catch {
    /* capture is best-effort */
  }
  window.addEventListener('touchmove', preventTouchScroll, { passive: false })
  drag.pickUp(s.id, 'touch')
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate?.(12)
}

function onPointerMove(ev: PointerEvent) {
  if (!pressStart || ev.pointerId !== pressStart.pointerId) return
  if (!float.value) {
    // Still waiting for the long-press: real movement means the user is scrolling.
    if (Math.hypot(ev.clientX - pressStart.x, ev.clientY - pressStart.y) > MOVE_TOLERANCE_PX) endTouch()
    return
  }
  float.value.x = ev.clientX
  float.value.y = ev.clientY
  drag.over(targetAtPoint(ev.clientX, ev.clientY))
}

function onPointerUp(ev: PointerEvent) {
  if (!pressStart || ev.pointerId !== pressStart.pointerId) return
  if (!float.value) {
    endTouch()
    return
  }
  drag.over(targetAtPoint(ev.clientX, ev.clientY))
  const outcome = drag.drop()
  if (outcome === 'rejected' || outcome === 'none') {
    // Animate the floating card back to where it came from.
    const f = float.value
    f.returning = true
    f.x = f.originX + f.offsetX
    f.y = f.originY + f.offsetY
    setTimeout(() => endTouch(), 260)
  } else {
    endTouch()
  }
  afterDrop(outcome)
}

function onPointerCancel() {
  if (float.value) drag.cancel(false)
  endTouch()
}

function endTouch() {
  clearPress()
  pressStart = null
  float.value = null
  // Let the synthetic dragstart (if any) see the flag before clearing it.
  setTimeout(() => (touchPointerActive.value = false), 0)
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', onPointerUp)
  window.removeEventListener('pointercancel', onPointerCancel)
  window.removeEventListener('touchmove', preventTouchScroll)
}

function clearPress() {
  if (pressTimer) clearTimeout(pressTimer)
  pressTimer = null
}

function targetAtPoint(x: number, y: number): DropTarget | null {
  if (typeof document === 'undefined') return null
  const el = document.elementFromPoint(x, y)?.closest('[data-drop]') as HTMLElement | null
  if (!el) return null
  const v = el.dataset.drop
  if (v === 'prev' || v === 'next') return { kind: v }
  const day = Number(v)
  return day >= 1 && day <= 7 ? { kind: 'day', day } : null
}

function onContextMenu(ev: Event) {
  if (touchPointerActive.value) ev.preventDefault()
}

onBeforeUnmount(endTouch)

/* ─────────────── keyboard ─────────────── */

const confirmBtn = ref<HTMLButtonElement | null>(null)
const rootEl = ref<HTMLElement | null>(null)

function refocusCard(id: number) {
  nextTick(() => {
    const el = rootEl.value?.querySelector<HTMLElement>(`[data-session-id="${id}"]`)
    el?.focus()
  })
}

function onCardKeydown(sessionId: number, ev: KeyboardEvent) {
  const active = drag.mode.value === 'keyboard' && drag.draggingId.value === sessionId
  if (!active) {
    if (ev.key === 'm' || ev.key === 'M') {
      ev.preventDefault()
      ev.stopPropagation()
      drag.pickUp(sessionId, 'keyboard')
    }
    return
  }
  const t = drag.target.value
  switch (ev.key) {
    case 'ArrowLeft':
    case 'ArrowUp':
      ev.preventDefault()
      ev.stopPropagation()
      drag.over(step(t, -1))
      break
    case 'ArrowRight':
    case 'ArrowDown':
      ev.preventDefault()
      ev.stopPropagation()
      drag.over(step(t, 1))
      break
    case 'Enter':
    case ' ':
      ev.preventDefault()
      ev.stopPropagation()
      afterDrop(drag.drop())
      break
    case 'Escape':
      ev.preventDefault()
      ev.stopPropagation()
      drag.cancel()
      break
    case 'Tab':
      drag.cancel()
      break
  }
}

function step(t: DropTarget | null, dir: -1 | 1): DropTarget {
  const edges = props.allowCrossWeek
  if (!t) return { kind: 'day', day: dir < 0 ? 7 : 1 }
  if (t.kind === 'prev') return dir > 0 ? { kind: 'day', day: 1 } : t
  if (t.kind === 'next') return dir < 0 ? { kind: 'day', day: 7 } : t
  const next = t.day + dir
  if (next < 1) return edges && drag.canPrev.value ? { kind: 'prev' } : t
  if (next > 7) return edges && drag.canNext.value ? { kind: 'next' } : t
  return { kind: 'day', day: next }
}

/* ─────────────── shared drop follow-up ─────────────── */

function afterDrop(outcome: ReturnType<typeof drag.drop>) {
  if (outcome === 'confirm') nextTick(() => confirmBtn.value?.focus())
}

function onConfirm() {
  const id = drag.pending.value?.sessionId
  drag.confirmPending()
  if (id !== undefined) refocusCard(id)
}
function onCancelPending() {
  const id = drag.pending.value?.sessionId
  drag.cancelPending()
  if (id !== undefined) refocusCard(id)
}
</script>

<template>
  <div ref="rootEl" class="relative">
    <!-- Live region: drag announcements for screen readers -->
    <p class="sr-only" aria-live="polite" aria-atomic="true">{{ drag.announcement.value }}</p>

    <!-- Form projection + cross-week edge zones -->
    <div class="flex items-stretch gap-2 mb-2">
      <div
        v-if="showEdges"
        data-drop="prev"
        class="shrink-0 w-20 rounded-card-tight border-2 flex flex-col items-center justify-center text-center px-1 transition"
        :class="edgeClass('prev')"
        :aria-disabled="!drag.canPrev.value"
        @dragover="onDragOver({ kind: 'prev' }, $event)"
        @dragleave="onDragLeave"
        @drop="onDrop({ kind: 'prev' }, $event)"
      >
        <span class="text-[11px] font-mono uppercase tracking-mono font-bold">‹ prev week</span>
        <span v-if="edgeIssues.kind === 'prev' && edgeIssues.issues[0]" class="text-[11px] leading-tight mt-0.5">{{ edgeIssues.issues[0].message }}</span>
      </div>
      <PlanWeekLoadPreview
        class="flex-1 min-w-0"
        :baseline="drag.baselineFitness.value"
        :preview="drag.previewFitness.value"
        :active="drag.target.value !== null"
        :seeded="effectiveSeed != null"
        :basis="formBasis"
        :outline-load="outlineLoad"
        :actual-days="Object.keys(loadOverrides ?? {}).filter((k) => k < todayIso).length"
      />
      <div
        v-if="showEdges"
        data-drop="next"
        class="shrink-0 w-20 rounded-card-tight border-2 flex flex-col items-center justify-center text-center px-1 transition"
        :class="edgeClass('next')"
        :aria-disabled="!drag.canNext.value"
        @dragover="onDragOver({ kind: 'next' }, $event)"
        @dragleave="onDragLeave"
        @drop="onDrop({ kind: 'next' }, $event)"
      >
        <span class="text-[11px] font-mono uppercase tracking-mono font-bold">next week ›</span>
        <span v-if="edgeIssues.kind === 'next' && edgeIssues.issues[0]" class="text-[11px] leading-tight mt-0.5">{{ edgeIssues.issues[0].message }}</span>
      </div>
    </div>

    <!-- Soft-warning confirm affordance -->
    <div
      v-if="drag.pending.value"
      role="alertdialog"
      aria-labelledby="week-move-confirm-label"
      class="mb-2 rounded-card-tight border border-warn/50 bg-warn-soft px-3 py-2 flex flex-wrap items-center gap-2"
      @keydown.esc.prevent="onCancelPending"
    >
      <span id="week-move-confirm-label" class="text-[11.5px] text-ink-2 flex-1 min-w-[180px]">
        <span class="font-bold text-warn">Heads up:</span>
        {{ drag.pending.value.warnings.map((w) => w.message).join(' · ') }} — move to {{ drag.pending.value.label }} anyway?
      </span>
      <button
        ref="confirmBtn"
        type="button"
        class="text-[11px] font-bold rounded-md px-2.5 py-1 bg-ink text-bg focus-coral"
        @click="onConfirm"
      >Move</button>
      <button type="button" class="text-[11px] rounded-md px-2.5 py-1 border border-line text-ink-2 focus-coral" @click="onCancelPending">
        Cancel
      </button>
    </div>

    <div class="pb-1" @dragleave="onDragLeave">
      <!-- Phones: one row per day. From md: seven columns. -->
      <div class="grid grid-cols-1 md:grid-cols-7 gap-1.5 md:gap-2">
        <div
          v-for="d in days"
          :key="d.day"
          role="button"
          tabindex="0"
          :data-drop="d.day"
          :aria-label="`${d.label} ${d.dateNum}${d.races.length ? `, race: ${d.races.map((r) => r.name).join(', ')}` : ''}, ${d.sessions.length} session${d.sessions.length === 1 ? '' : 's'}`"
          class="rounded-card-tight border p-2 flex flex-row flex-wrap md:flex-col md:flex-nowrap gap-2 md:gap-1.5 min-h-[52px] md:min-h-[150px] cursor-pointer transition focus-coral"
          :class="columnClass(d)"
          @click="emit('focus', d.day)"
          @keydown.enter="emit('focus', d.day)"
          @dragover="onDragOver({ kind: 'day', day: d.day }, $event)"
          @dragleave="onDragLeave"
          @drop="onDrop({ kind: 'day', day: d.day }, $event)"
        >
          <!-- Header -->
          <div class="w-10 md:w-auto shrink-0 flex flex-col md:flex-row items-start md:items-baseline md:justify-between gap-0.5">
            <span class="text-[11px] font-mono uppercase tracking-mono" :class="d.isToday ? 'text-accent font-bold' : 'text-mute'">{{ d.label }}</span>
            <span class="font-display font-extrabold text-[15px] leading-none" :class="d.isToday ? 'text-accent' : ''">{{ d.dateNum }}</span>
            <span v-if="d.minutes" class="md:hidden text-[10.5px] font-mono text-mute-2 tnum mt-0.5">{{ fmtMin(d.minutes) }}</span>
          </div>

          <!-- Inline rule warnings for the hovered target -->
          <ul v-if="d.issues.length" class="flex flex-col gap-1 basis-full md:basis-auto order-last md:order-none">
            <li
              v-for="i in d.issues"
              :key="i.code + i.message"
              class="rounded border px-1.5 py-1 text-[11px] leading-tight font-medium"
              :class="issueClass(i)"
            >
              <span class="font-mono font-bold uppercase text-[11px] tracking-mono block">{{ i.severity === 'hard' ? 'blocked' : 'warning' }}</span>
              {{ i.message }}
            </li>
          </ul>

          <!-- Session cards -->
          <div class="flex flex-row flex-wrap md:flex-col md:flex-nowrap gap-1.5 flex-1 min-w-0">
            <!-- Race day: the race itself, above whatever else is planned -->
            <NuxtLink
              v-for="r in d.races"
              :key="`race-${r.id}`"
              :to="`/races/${r.id}`"
              class="rounded-md bg-accent text-bg pl-2 pr-1.5 py-1.5 flex-1 basis-full min-w-0 md:basis-auto md:flex-none hover:opacity-90 transition focus-coral"
              :title="`${r.name} · ${r.distanceLabel}`"
              @click.stop
            >
              <div class="flex items-center justify-between gap-1 mb-0.5">
                <span class="flex items-center gap-1 text-[11px] font-mono uppercase tracking-mono font-bold">
                  <svg viewBox="0 0 24 24" class="w-3 h-3 shrink-0" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="RACE_FLAG_ICON" /></svg>
                  Race
                </span>
                <span v-if="r.priority" class="text-[11px] font-mono font-bold tnum opacity-80">{{ r.priority }}</span>
              </div>
              <div class="text-[11px] leading-tight font-semibold truncate">{{ r.name }}</div>
              <div class="text-[11px] leading-tight opacity-80 truncate">{{ r.distanceLabel }}</div>
            </NuxtLink>
            <div
              v-for="s in d.sessions"
              :key="s.id"
              draggable="true"
              tabindex="0"
              :data-session-id="s.id"
              aria-roledescription="draggable session"
              :aria-grabbed="drag.draggingId.value === s.id"
              :aria-label="`${s.type} ${s.title}${s.durationMin ? `, ${fmtMin(s.durationMin)}` : ''}${s.hard ? ', hard' : ''}. Press M to move.`"
              class="tp-card rounded-md border border-line bg-bg/70 pl-2 pr-1.5 py-1.5 relative overflow-hidden cursor-grab active:cursor-grabbing transition-opacity focus-coral flex-1 basis-[calc(50%-3px)] min-w-0 md:basis-auto md:flex-none"
              :class="[
                s.skipped || s.missed ? 'opacity-60' : '',
                drag.draggingId.value === s.id ? 'opacity-40 ring-1 ring-ink' : '',
                drag.snapBackId.value === s.id ? 'tp-snapback ring-1 ring-danger' : '',
              ]"
              @click.stop="emit('focus', d.day)"
              @dragstart="onDragStart(s.id, $event)"
              @dragend="onDragEnd"
              @pointerdown="onPointerDown(s.id, $event)"
              @contextmenu="onContextMenu"
              @keydown="onCardKeydown(s.id, $event)"
            >
              <span class="absolute left-0 top-0 bottom-0 w-[3px]" :style="{ background: s.color }" />
              <div class="flex items-center justify-between gap-1 mb-0.5">
                <span class="text-[11px] font-mono uppercase tracking-mono font-bold" :style="{ color: s.color }">
                  {{ s.type }}<span v-if="s.hard" class="ml-1 text-danger" title="Hard session">●</span>
                </span>
                <span class="flex items-center gap-1 shrink-0">
                  <span class="text-[11px] font-mono text-mute-2 tnum">{{ fmtMin(s.durationMin) }}</span>
                  <span
                    v-if="s.verdict !== 'pending'"
                    class="w-3.5 h-3.5 rounded-full flex items-center justify-center text-[9px] leading-none text-white"
                    :style="{ background: VERDICT[s.verdict].color }"
                    :title="VERDICT[s.verdict].label"
                  ><span aria-hidden="true">{{ s.verdict === 'hit' ? '✓' : s.verdict === 'under' ? '½' : s.verdict === 'over' ? '!' : '✕' }}</span><span class="sr-only">{{ VERDICT[s.verdict].label }}</span></span>
                </span>
              </div>
              <div class="text-[11px] leading-tight font-medium truncate" :class="s.skipped || s.missed ? 'line-through text-mute' : 'text-ink-2'">
                {{ s.title }}
              </div>
              <div v-if="s.movedTo" class="text-[11px] font-mono text-mute mt-0.5">→ {{ fmtDate(s.movedTo) }}</div>
            </div>

            <!-- Ghost of the dragged card in the target column -->
            <div
              v-if="d.ghost"
              aria-hidden="true"
              class="rounded-md border border-dashed pl-2 pr-1.5 py-1.5 relative overflow-hidden"
              :class="d.severity === 'hard' ? 'border-danger opacity-60' : d.severity === 'soft' ? 'border-warn opacity-80' : 'border-accent opacity-80'"
            >
              <span class="absolute left-0 top-0 bottom-0 w-[3px]" :style="{ background: sportColor(d.ghost.type) }" />
              <div class="flex items-center justify-between gap-1 mb-0.5">
                <span class="text-[11px] font-mono uppercase tracking-mono font-bold" :style="{ color: sportColor(d.ghost.type) }">{{ d.ghost.type }}</span>
                <span class="text-[11px] font-mono text-mute-2 tnum shrink-0">{{ fmtMin(d.ghost.durationMin) }}</span>
              </div>
              <div class="text-[11px] leading-tight font-medium truncate text-ink-2">{{ d.ghost.title }}</div>
            </div>

            <!-- Unplanned workouts (not draggable: they're done, not planned) -->
            <NuxtLink
              v-for="e in d.extras"
              :key="e.workoutId"
              :to="`/activities/${e.workoutId}`"
              class="rounded-md border border-dashed pl-2 pr-1.5 py-1.5 relative overflow-hidden flex-1 basis-[calc(50%-3px)] min-w-0 md:basis-auto md:flex-none hover:bg-bg transition focus-coral"
              :style="{ borderColor: `color-mix(in srgb, ${sportColor(e.sport)} 60%, transparent)` }"
              :title="`Unplanned: ${e.title}`"
              @click.stop
            >
              <div class="flex items-center justify-between gap-1 mb-0.5">
                <span class="text-[11px] font-mono uppercase tracking-mono font-bold" :style="{ color: sportColor(e.sport) }">+ {{ e.sport }}</span>
                <span class="text-[11px] font-mono text-mute-2 tnum shrink-0">{{ fmtMin(e.durationMin) }}</span>
              </div>
              <div class="text-[11px] leading-tight font-medium truncate text-ink-2">{{ e.title }}</div>
            </NuxtLink>

            <!-- Rest day -->
            <div v-if="d.sessions.length === 0 && d.extras.length === 0 && d.races.length === 0 && !d.ghost" class="flex-1 flex items-center md:justify-center">
              <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">rest</span>
            </div>
          </div>

          <!-- Footer: minutes + intensity-weighted load bar (live while dragging) -->
          <div v-if="d.minutes > 0 || dragging" class="hidden md:block pt-1 border-t border-line/60">
            <div class="flex items-baseline justify-between text-[11px] font-mono tnum">
              <span class="text-mute">
                {{ d.minutes ? fmtMin(d.minutes) : '—' }}
                <span v-if="d.minutesDelta" :class="d.minutesDelta > 0 ? 'text-warn' : 'text-positive'">{{ d.minutesDelta > 0 ? '+' : '' }}{{ fmtMin(Math.abs(d.minutesDelta)) }}</span>
              </span>
              <span class="text-mute-2" title="Estimated training load (intensity-weighted)">
                {{ d.load }}<span v-if="d.loadDelta" :class="d.loadDelta > 0 ? 'text-warn' : 'text-positive'"> {{ d.loadDelta > 0 ? '+' : '' }}{{ d.loadDelta }}</span>
              </span>
            </div>
            <div class="relative h-1 mt-1 rounded-full bg-line/60 overflow-hidden">
              <div
                v-if="d.loadDelta"
                class="absolute inset-y-0 left-0 rounded-full bg-mute-2/50"
                :style="{ width: `${d.basePct}%` }"
              />
              <div
                class="absolute inset-y-0 left-0 rounded-full transition-[width] duration-200"
                :class="d.loadDelta > 0 ? 'bg-warn' : d.loadDelta < 0 ? 'bg-positive' : 'bg-ink-2'"
                :style="{ width: `${d.loadPct}%` }"
              />
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Touch drag: floating card following the finger -->
    <div
      v-if="float"
      aria-hidden="true"
      class="fixed z-50 pointer-events-none rounded-md border border-ink bg-card shadow-soft pl-2 pr-1.5 py-1.5 overflow-hidden"
      :class="float.returning ? 'transition-transform duration-200 ease-out' : 'scale-105'"
      :style="{
        width: `${float.width}px`,
        left: '0px',
        top: '0px',
        transform: `translate(${float.x - float.offsetX}px, ${float.y - float.offsetY}px)`,
      }"
    >
      <span class="absolute left-0 top-0 bottom-0 w-[3px]" :style="{ background: float.color }" />
      <div class="flex items-center justify-between gap-1 mb-0.5">
        <span class="text-[11px] font-mono uppercase tracking-mono font-bold" :style="{ color: float.color }">{{ float.type }}</span>
        <span class="text-[11px] font-mono text-mute-2 tnum shrink-0">{{ fmtMin(float.durationMin) }}</span>
      </div>
      <div class="text-[11px] leading-tight font-medium truncate text-ink-2">{{ float.title }}</div>
    </div>

    <!-- Toast: blocked moves, and the stacking warning after a move. On body so the bottom nav can't cover it. -->
    <Teleport to="body">
      <Transition name="tp-toast">
        <div
          v-if="drag.toast.value"
          role="alert"
          data-testid="week-move-toast"
          class="fixed z-50 left-1/2 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] md:bottom-6 -translate-x-1/2 w-max max-w-[min(92vw,440px)] rounded-card-tight border px-3 py-2 shadow-soft text-[12px] font-medium flex items-start gap-2"
          :class="drag.toast.value.tone === 'danger' ? 'bg-danger-soft border-danger/50 text-danger' : 'bg-warn-soft border-warn/50 text-ink-2'"
        >
          <span>
            <span v-if="drag.toast.value.tone === 'warn'" class="font-bold text-warn">Moved. Heads up: </span>{{ drag.toast.value.message }}
          </span>
          <button type="button" class="shrink-0 text-mute hover:text-ink leading-none focus-coral" aria-label="Dismiss" @click="drag.dismissToast()">✕</button>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
.tp-card {
  -webkit-touch-callout: none;
  user-select: none;
  touch-action: manipulation;
}
.tp-snapback {
  animation: tp-snapback 480ms cubic-bezier(0.36, 0.07, 0.19, 0.97);
}
@keyframes tp-snapback {
  0% { transform: translateX(0) scale(1.04); }
  20% { transform: translateX(-5px); }
  40% { transform: translateX(4px); }
  60% { transform: translateX(-3px); }
  80% { transform: translateX(2px); }
  100% { transform: translateX(0) scale(1); }
}
.tp-toast-enter-active,
.tp-toast-leave-active {
  transition: opacity 180ms ease, transform 180ms ease;
}
.tp-toast-enter-from,
.tp-toast-leave-to {
  opacity: 0;
  transform: translate(-50%, 8px);
}
@media (prefers-reduced-motion: reduce) {
  .tp-snapback { animation: none; }
}
</style>
