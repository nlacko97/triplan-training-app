<script setup lang="ts">
/**
 * /plan — hybrid lens.
 *
 *   1. TodayHero — what to do right now (or recover and what's next).
 *   2. The arc — compact BlockJourney + multi-week LoadChart, the macro story.
 *   3. Week — switcher + 7-day strip + focused-day detail with structured sessions.
 *   4. Week check-in + coach notes (inline, not a side rail).
 *
 * Plan generation/regen/archive lives in a banner above when no plan exists or
 * the user explicitly requests it.
 */
import {
  sessionLogKey,
  type ApiPlan,
  type ApiPlanSession,
  type ApiSessionLogEntry,
  type ApiSessionMatch,
  type ApiWeeklyCheckinEntry,
  type PlanGenerationInput,
} from '~~/shared/schemas/plan'
import { addDaysIso } from '~~/shared/planRules'
import type {
  CustomSessionCreateInput,
  CustomSessionPayload,
  SessionLogInput,
  WeeklyCheckinInput,
} from '~~/shared/schemas/sessionLog'

import type {
  ReflowProposal,
  WeeklyReviewDto,
} from '~~/server/services/review/types'

definePageMeta({ middleware: 'auth' })

type RaceRow = {
  id: number
  name: string
  distance: string
  raceDate: string
  location: string | null
}

const route = useRoute()
const router = useRouter()
const api = useApi()
const { confirm } = useConfirm()

const plan = ref<ApiPlan | null>(null)
const races = ref<RaceRow[]>([])
const loading = ref(false)
const generating = ref(false)
const error = ref<string | null>(null)
const notice = ref<string | null>(null)
const pushingId = ref<number | null>(null)
const showForm = ref(false)

const selectedWeek = ref<number>(1)
const focusedDay = ref<number>(1)

const logDialog = ref<{ open: boolean; session: ApiPlanSession | null }>({
  open: false,
  session: null,
})
const editDialog = ref<{
  open: boolean
  session: ApiPlanSession | null
  weekNumber: number | null
  defaultDay: number
}>({ open: false, session: null, weekNumber: null, defaultDay: 1 })
const checkinDialog = ref<{ open: boolean; weekNumber: number | null }>({
  open: false,
  weekNumber: null,
})

async function load() {
  loading.value = true
  try {
    const [p, r] = await Promise.all([
      api<{ plan: ApiPlan | null }>('/api/plan/active'),
      api<{ races: RaceRow[] }>('/api/races'),
    ])
    plan.value = p.plan
    races.value = r.races
    showForm.value = !p.plan
    if (p.plan) {
      const today = localTodayIso()
      const current =
        findCurrentPlanWeek(p.plan.weeks, today) ??
        (isPlanFinished(p.plan.weeks, today) ? p.plan.weeks[p.plan.weeks.length - 1] : p.plan.weeks[0])

      const initial = Number(route.query.week)
      selectedWeek.value =
        route.query.focus !== 'today' &&
        Number.isInteger(initial) &&
        p.plan.weeks.some((w) => w.weekNumber === initial)
          ? initial
          : current?.weekNumber ?? 1

      const week = p.plan.weeks.find((w) => w.weekNumber === selectedWeek.value)
      if (week) {
        const start = new Date(`${week.weekStartDate}T00:00:00Z`)
        const days = Math.floor(
          (new Date(`${today}T00:00:00Z`).getTime() - start.getTime()) / 86_400_000,
        )
        focusedDay.value = days >= 0 && days <= 6 ? days + 1 : 1
      }
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Failed to load plan.'
  } finally {
    loading.value = false
  }
}
await load()

/** `?focus=today` (command palette): jump to the current week + today's day. */
function applyFocusQuery() {
  if (route.query.focus !== 'today' || !plan.value) return
  selectWeek(currentWeekNumber.value)
  const rest = { ...route.query }
  delete rest.focus
  router.replace({ query: { ...rest, week: String(currentWeekNumber.value) } })
}
applyFocusQuery()
watch(() => route.query.focus, applyFocusQuery)

watch(selectedWeek, (n) => {
  router.replace({ query: { ...route.query, week: String(n) } })
})

const currentWeekNumber = computed(() => {
  if (!plan.value) return 1
  const today = localTodayIso()
  const w =
    findCurrentPlanWeek(plan.value.weeks, today) ??
    (isPlanFinished(plan.value.weeks, today) ? plan.value.weeks[plan.value.weeks.length - 1] : plan.value.weeks[0])
  return w?.weekNumber ?? 1
})

/** Today is past the final week: nothing in this plan is "now" any more. */
const planFinished = computed(() => !!plan.value && isPlanFinished(plan.value.weeks, localTodayIso()))
const planEndLabel = computed(() => {
  const last = plan.value?.weeks[plan.value.weeks.length - 1]
  if (!last) return ''
  return new Date(`${addDaysIso(last.weekStartDate, 6)}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })
})

const activeWeek = computed(() =>
  plan.value?.weeks.find((w) => w.weekNumber === selectedWeek.value) ?? null,
)

const weekSessions = computed(() =>
  plan.value?.sessions.filter((s) => s.weekNumber === selectedWeek.value) ?? [],
)
const focusedDayDate = computed(() => {
  if (!activeWeek.value) return ''
  const start = new Date(`${activeWeek.value.weekStartDate}T00:00:00Z`)
  start.setUTCDate(start.getUTCDate() + (focusedDay.value - 1))
  return start.toISOString().slice(0, 10)
})
const focusedDaySessions = computed(() =>
  weekSessions.value
    .filter((s) => s.dayOfWeek === focusedDay.value)
    .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate)),
)
const activeCheckin = computed<ApiWeeklyCheckinEntry | null>(() =>
  plan.value?.checkins[String(selectedWeek.value)] ?? null,
)

/* ─────────────── weekly review + reflow + board context ─────────────── */

const review = ref<WeeklyReviewDto | null>(null)
const reflow = ref<{ proposal: ReflowProposal | null; blocked: Array<{ title: string; reasons: string[] }> }>({
  proposal: null,
  blocked: [],
})
const reflowBusy = ref(false)
const form = ref<{ ctl: number; atl: number } | null>(null)

async function loadExtras() {
  if (!plan.value) return
  // Each is optional garnish: a failure must never break the plan page.
  const [rv, rf, st] = await Promise.allSettled([
    api<{ review: WeeklyReviewDto | null }>('/api/plan/review/last'),
    api<{ proposal: ReflowProposal | null; blocked: Array<{ title: string; reasons: string[] }> }>('/api/plan/reflow'),
    api<{ formNow?: { ctl: number | null; atl: number | null } | null }>('/api/stats/progress'),
  ])
  review.value = rv.status === 'fulfilled' ? rv.value.review : null
  reflow.value =
    rf.status === 'fulfilled' ? { proposal: rf.value.proposal, blocked: rf.value.blocked ?? [] } : { proposal: null, blocked: [] }
  const f = st.status === 'fulfilled' ? st.value.formNow : null
  form.value = f && f.ctl != null && f.atl != null ? { ctl: f.ctl, atl: f.atl } : null
}
onMounted(loadExtras)

// Only a *completed* week gets the card, and only next to the current week.
const reviewVisible = computed(
  () => !!review.value && review.value.metrics.complete && selectedWeek.value === currentWeekNumber.value,
)
const reflowVisible = computed(
  () => !!reflow.value.proposal && reflow.value.proposal.weekNumber === selectedWeek.value,
)

async function decideReflow(decision: 'apply' | 'dismiss') {
  const proposal = reflow.value.proposal
  if (!proposal || reflowBusy.value) return
  reflowBusy.value = true
  error.value = null
  try {
    await api('/api/plan/reflow/apply', {
      method: 'POST',
      body: { signature: proposal.signature, decision },
    })
    notice.value =
      decision === 'apply'
        ? 'Week reflowed. You can revert each change from the coach thread “Week reflow”.'
        : null
    await load()
    await loadExtras()
  } catch (e) {
    error.value = extractError(e)
    await loadExtras()
  } finally {
    reflowBusy.value = false
  }
}

/** Sessions in the weeks next to the selected one (Sun↔Mon rule checks). */
const neighborSessions = computed(() =>
  plan.value?.sessions.filter(
    (s) => s.weekNumber === selectedWeek.value - 1 || s.weekNumber === selectedWeek.value + 1,
  ) ?? [],
)
const isRaceWeek = computed(() => {
  const w = activeWeek.value
  if (!w || !plan.value) return false
  const end = new Date(`${w.weekStartDate}T00:00:00Z`)
  end.setUTCDate(end.getUTCDate() + 6)
  const endIso = end.toISOString().slice(0, 10)
  return plan.value.races.some(
    (r) => (r.priority === 'A' || r.priority === 'B') && r.raceDate >= w.weekStartDate && r.raceDate <= endIso,
  )
})

/* ─────────────── reconciliation (synced-workout pairing) ─────────────── */

const reconciliation = computed<Record<string, ApiSessionMatch>>(
  () => plan.value?.reconciliation ?? {},
)

/**
 * Aggregate progress lens: manual logs overlaid with auto-completions derived
 * from reconciliation matches. A confidently matched synced workout counts as
 * "done" (with its real duration) so the week hero, day strip, and load chart
 * fill in from your watch without a manual tap. Manual logs always win — the
 * athlete's explicit call is never overridden by the algorithm.
 *
 * Per-session manual controls keep using `plan.logs` (not this), so tapping
 * Done/Skip stays a manual action; the auto state is shown separately on the
 * card via the match itself.
 */
const mergedLogs = computed<Record<string, ApiSessionLogEntry>>(() => {
  if (!plan.value) return {}
  const out: Record<string, ApiSessionLogEntry> = { ...plan.value.logs }
  for (const [key, match] of Object.entries(plan.value.reconciliation)) {
    if (out[key]) continue // a manual log already covers this session
    if (match.status !== 'matched_auto' && match.status !== 'manual_locked') continue
    if (!match.primary) continue
    const dur = (match.primary.durationMin ?? 0) + (match.secondary?.durationMin ?? 0)
    out[key] = {
      sessionKey: match.sessionKey,
      weekNumber: match.weekNumber,
      status: 'completed',
      actualDurationMin: dur > 0 ? dur : null,
      rpe: match.primary.rpe ?? null,
      notes: null,
      updatedAt: new Date().toISOString(),
      source: 'auto',
    }
  }
  return out
})

const reconKey = (s: ApiPlanSession) => `${s.sessionKey}_${s.weekNumber}`

async function acceptMatch(session: ApiPlanSession) {
  try {
    await api(`/api/reconcile/matches/${encodeURIComponent(reconKey(session))}/accept`, {
      method: 'POST',
    })
    await load()
  } catch (e) {
    error.value = extractError(e)
  }
}

async function rejectMatch(session: ApiPlanSession) {
  try {
    await api(`/api/reconcile/matches/${encodeURIComponent(reconKey(session))}/reject`, {
      method: 'POST',
    })
    await load()
  } catch (e) {
    error.value = extractError(e)
  }
}

const refreshing = ref(false)
async function refreshMatches() {
  if (refreshing.value) return
  error.value = null
  notice.value = null
  refreshing.value = true
  try {
    await api('/api/reconcile/run', { method: 'POST' })
    await load()
    notice.value = 'Checked for synced workouts — your plan reflects the latest from intervals.icu.'
  } catch (e) {
    error.value = extractError(e)
  } finally {
    refreshing.value = false
  }
}

/* ─────────────── plan-level actions ─────────────── */

async function generate(input: PlanGenerationInput) {
  error.value = null
  generating.value = true
  // Capture the active plan id BEFORE generation. Generation runs inside a
  // single DB transaction: on real success we'll see a new plan id; on failure
  // the transaction rolls back and the old plan stays active. Without this
  // baseline we'd misread "old plan still there" as "new plan landed" and
  // silently swallow real errors.
  const previousPlanId = plan.value?.id ?? null
  try {
    await api('/api/plan/generate', { method: 'POST', body: input })
    await load()
    showForm.value = false
  } catch (e: unknown) {
    // Generation can take 60-120s on big plans. Some clients (browser fetch
    // watchdog, dev proxies, intermittent network) bail before the server
    // finishes — but the server completes the transaction either way. Before
    // showing the error, re-poll the active plan; only auto-recover if a NEW
    // plan landed (different id). Otherwise this is a genuine failure and the
    // user needs to see the message.
    try {
      await load()
      if (plan.value && plan.value.id !== previousPlanId) {
        showForm.value = false
        return
      }
    } catch {
      // fall through to the error path with the original message
    }
    error.value = extractError(e)
  } finally {
    generating.value = false
  }
}

async function regenerate() {
  const ok = await confirm({
    title: 'Start a new plan?',
    message:
      'Your current plan will be archived. Past sessions stay in history but the active plan is replaced.',
    confirmLabel: 'Start over',
  })
  if (!ok) return
  showForm.value = true
}

async function archivePlan() {
  const ok = await confirm({
    title: 'Archive this plan?',
    message: 'You can generate a fresh one afterward.',
    confirmLabel: 'Archive',
    tone: 'danger',
  })
  if (!ok) return
  try {
    await api('/api/plan/active', { method: 'DELETE' })
    plan.value = null
    showForm.value = true
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Failed to archive.'
  }
}

/** Reasons from a 422 move rejection (`data.reasons`, possibly nested). */
function moveReasons(e: unknown): string[] | null {
  const body = (e as { data?: { reasons?: unknown; data?: { reasons?: unknown } } } | null)?.data
  const reasons = body?.reasons ?? body?.data?.reasons
  return Array.isArray(reasons) && reasons.length ? (reasons as string[]) : null
}

function extractError(e: unknown): string {
  const reasons = moveReasons(e)
  if (reasons) return reasons.join(' ')
  if (typeof e === 'object' && e !== null && 'data' in e) {
    const data = (e as { data?: { statusMessage?: string; message?: string } }).data
    if (data?.statusMessage) return data.statusMessage
    if (data?.message) return data.message
  }
  if (e instanceof Error) return e.message
  return 'Plan operation failed.'
}

function selectWeek(weekNumber: number) {
  selectedWeek.value = weekNumber
  if (weekNumber === currentWeekNumber.value && activeWeek.value) {
    const today = localTodayIso()
    const start = new Date(`${activeWeek.value.weekStartDate}T00:00:00Z`)
    const days = Math.floor(
      (new Date(`${today}T00:00:00Z`).getTime() - start.getTime()) / 86_400_000,
    )
    focusedDay.value = days >= 0 && days <= 6 ? days + 1 : 1
  } else {
    focusedDay.value = 1
  }
}

/* ─────────────── log + edit + checkin wiring ─────────────── */

function patchLog(session: ApiPlanSession, entry: ApiSessionLogEntry | null) {
  if (!plan.value) return
  const key = sessionLogKey(session.sessionKey, session.weekNumber)
  const next = { ...plan.value.logs }
  if (entry) next[key] = entry
  else delete next[key]
  plan.value = { ...plan.value, logs: next }
}

function patchCheckin(weekNumber: number, entry: ApiWeeklyCheckinEntry | null) {
  if (!plan.value) return
  const next = { ...plan.value.checkins }
  if (entry) next[String(weekNumber)] = entry
  else delete next[String(weekNumber)]
  plan.value = { ...plan.value, checkins: next }
}

async function postLog(session: ApiPlanSession, input: SessionLogInput) {
  try {
    const res = await api<{ log: ApiSessionLogEntry }>(
      `/api/plan/sessions/${session.id}/log`,
      { method: 'PUT', body: input },
    )
    patchLog(session, res.log)
  } catch (e) {
    error.value = extractError(e)
  }
}

async function deleteLog(session: ApiPlanSession) {
  try {
    await api(`/api/plan/sessions/${session.id}/log`, { method: 'DELETE' })
    patchLog(session, null)
  } catch (e) {
    error.value = extractError(e)
  }
}

async function quickMark(session: ApiPlanSession, status: 'completed' | 'skipped') {
  await postLog(session, { status, actualDurationMin: null, rpe: null, notes: null })
}

function openLogDialog(session: ApiPlanSession) {
  logDialog.value = { open: true, session }
}

async function submitLogDialog(input: SessionLogInput) {
  if (!logDialog.value.session) return
  await postLog(logDialog.value.session, input)
  logDialog.value = { open: false, session: null }
}

async function clearLogFromDialog() {
  if (!logDialog.value.session) return
  await deleteLog(logDialog.value.session)
  logDialog.value = { open: false, session: null }
}

function openEditDialog(session: ApiPlanSession) {
  editDialog.value = {
    open: true,
    session,
    weekNumber: session.weekNumber,
    defaultDay: session.dayOfWeek,
  }
}

function openAddDialog(dayOfWeek: number) {
  editDialog.value = {
    open: true,
    session: null,
    weekNumber: selectedWeek.value,
    defaultDay: dayOfWeek,
  }
}

async function submitCreate(input: CustomSessionCreateInput) {
  try {
    const res = await api<{ session: ApiPlanSession }>(`/api/plan/sessions/custom`, {
      method: 'POST',
      body: input,
    })
    if (plan.value) {
      const sessions = [...plan.value.sessions, res.session].sort((a, b) =>
        a.scheduledDate.localeCompare(b.scheduledDate),
      )
      plan.value = { ...plan.value, sessions }
    }
    editDialog.value = { open: false, session: null, weekNumber: null, defaultDay: 1 }
  } catch (e) {
    error.value = extractError(e)
  }
}

async function submitOverride(input: CustomSessionPayload) {
  const target = editDialog.value.session
  if (!target) return
  try {
    await api(`/api/plan/sessions/${target.id}/override`, { method: 'PUT', body: input })
    if (plan.value) {
      const sessions = plan.value.sessions.map((s) =>
        s.id === target.id
          ? {
              ...s,
              type: input.type ?? s.type,
              title: input.title ?? s.title,
              description:
                'description' in input ? (input.description ?? null) : s.description,
              durationMin:
                'durationMin' in input ? (input.durationMin ?? null) : s.durationMin,
              target: input.target ?? s.target,
              overridden: s.source === 'plan',
            }
          : s,
      )
      plan.value = { ...plan.value, sessions }
    }
    editDialog.value = { open: false, session: null, weekNumber: null, defaultDay: 1 }
  } catch (e) {
    error.value = extractError(e)
  }
}

async function clearOverride() {
  const target = editDialog.value.session
  if (!target) return
  try {
    await api(`/api/plan/sessions/${target.id}/override`, { method: 'DELETE' })
    await load()
    editDialog.value = { open: false, session: null, weekNumber: null, defaultDay: 1 }
  } catch (e) {
    error.value = extractError(e)
  }
}

async function deleteSession(session: ApiPlanSession) {
  const isCustom = session.source === 'custom'
  const ok = await confirm({
    title: `${isCustom ? 'Delete' : 'Remove'} “${session.title}”?`,
    message: isCustom
      ? `This custom session will be deleted. This can't be undone.${session.push ? ' It is also removed from your intervals.icu calendar.' : ''}`
      : `The session is removed from your plan (same as a coach removal). Clearing its override restores it.${session.push ? ' It is also removed from your intervals.icu calendar.' : ''}`,
    confirmLabel: isCustom ? 'Delete' : 'Remove',
    tone: 'danger',
  })
  if (!ok) return
  try {
    // Both paths also remove a pushed workout from the intervals.icu calendar;
    // `warning` says when that failed.
    const res = isCustom
      ? await api<{ warning?: string | null }>(`/api/plan/sessions/${session.id}`, { method: 'DELETE' })
      : // AI-planned rows can't be hard-deleted (periodisation); soft-delete via
        // a `{ deleted: true }` override, which /api/plan/active filters out.
        await api<{ warning?: string | null }>(`/api/plan/sessions/${session.id}/override`, {
          method: 'PUT',
          body: { deleted: true },
        })
    if (res?.warning) error.value = res.warning
    else if (session.push) notice.value = `“${session.title}” was also removed from your intervals.icu calendar.`
    if (plan.value) {
      const sessions = plan.value.sessions.filter((s) => s.id !== session.id)
      const key = sessionLogKey(session.sessionKey, session.weekNumber)
      const logs = { ...plan.value.logs }
      delete logs[key]
      plan.value = { ...plan.value, sessions, logs }
    }
  } catch (e) {
    error.value = extractError(e)
  }
}

async function moveSession(sessionId: number, newDate: string, targetDay: number) {
  if (!plan.value) return
  const s = plan.value.sessions.find((x) => x.id === sessionId)
  if (!s || s.scheduledDate === newDate) return
  const prev = { dayOfWeek: s.dayOfWeek, scheduledDate: s.scheduledDate, overridden: s.overridden }
  // Optimistic: re-slot the card immediately and follow it with the focus panel.
  plan.value = {
    ...plan.value,
    sessions: plan.value.sessions.map((x) =>
      x.id === sessionId
        ? { ...x, dayOfWeek: targetDay, scheduledDate: newDate, overridden: x.source === 'plan' ? true : x.overridden }
        : x,
    ),
  }
  focusedDay.value = targetDay
  try {
    const res = await api<{ warnings?: string[] }>(`/api/plan/sessions/${sessionId}/move`, {
      method: 'PUT',
      body: { newDate },
    })
    showMoveWarnings(res.warnings)
  } catch (e) {
    // Snap back on rejection.
    if (plan.value) {
      plan.value = {
        ...plan.value,
        sessions: plan.value.sessions.map((x) => (x.id === sessionId ? { ...x, ...prev } : x)),
      }
    }
    error.value = extractError(e)
    if (moveReasons(e)) await load()
  }
}

function showMoveWarnings(warnings: string[] | undefined) {
  if (warnings?.length) notice.value = warnings.join(' ')
}

/** Drop on the board's ‹ / › edge zones: the session lands in another week. */
async function moveAcrossWeek(sessionId: number, newDate: string) {
  error.value = null
  try {
    const res = await api<{ warnings?: string[] }>(`/api/plan/sessions/${sessionId}/move`, {
      method: 'PUT',
      body: { newDate },
    })
    showMoveWarnings(res.warnings)
  } catch (e) {
    error.value = extractError(e)
  }
  // Success or 422, refetch so the card lands (or snaps back) where the server says.
  await load()
}

async function pushSession(session: ApiPlanSession) {
  if (pushingId.value) return
  error.value = null
  notice.value = null
  pushingId.value = session.id
  try {
    const res = await api<{ parseDiffs: unknown[] }>(`/api/sync/intervals-icu/push`, {
      method: 'POST',
      body: { sessionId: session.id },
    })
    notice.value = res.parseDiffs.length
      ? `“${session.title}” pushed, but intervals.icu reads it differently from the preview. Open “Edit workout” and use “Check with intervals” to see what.`
      : `“${session.title}” pushed to intervals.icu. It syncs to your Garmin if "Upload planned workouts" is on there.`
    await load()
  } catch (e) {
    error.value = extractError(e)
  } finally {
    pushingId.value = null
  }
}

function openCheckin() {
  checkinDialog.value = { open: true, weekNumber: selectedWeek.value }
}

async function submitCheckin(input: WeeklyCheckinInput) {
  const wk = checkinDialog.value.weekNumber
  if (wk == null) return
  try {
    const res = await api<{ checkin: ApiWeeklyCheckinEntry }>(
      `/api/plan/checkins/${wk}`,
      { method: 'PUT', body: input },
    )
    patchCheckin(wk, res.checkin)
    checkinDialog.value = { open: false, weekNumber: null }
  } catch (e) {
    error.value = extractError(e)
  }
}

const checkinDialogWeek = computed(() => {
  const wk = checkinDialog.value.weekNumber
  if (wk == null) return null
  return plan.value?.weeks.find((w) => w.weekNumber === wk) ?? null
})
const checkinDialogExisting = computed(() => {
  const wk = checkinDialog.value.weekNumber
  if (wk == null) return null
  return plan.value?.checkins[String(wk)] ?? null
})

const logDialogExisting = computed(() => {
  const s = logDialog.value.session
  if (!s) return null
  return plan.value?.logs[sessionLogKey(s.sessionKey, s.weekNumber)] ?? null
})
</script>

<template>
  <div class="pt-3 pb-2 text-[11px] font-mono uppercase tracking-mono flex items-center justify-between text-mute-2">
    <span>TriPlan / Plan</span>
    <span v-if="plan && planFinished" class="flex items-center gap-1.5">
      <span class="w-1.5 h-1.5 rounded-full bg-mute-2" aria-hidden="true" />
      Finished
    </span>
    <span v-else-if="plan" class="flex items-center gap-1.5">
      <span class="w-1.5 h-1.5 rounded-full bg-accent" aria-hidden="true" />
      Active
    </span>
  </div>

  <header class="pt-3 pb-5 flex items-end justify-between gap-4 flex-wrap">
    <div class="min-w-0">
      <h1 class="font-display font-extrabold text-[28px] md:text-[34px] leading-[1] tracking-tight">
        Training plan
      </h1>
      <p class="text-[13px] text-mute mt-1 leading-relaxed">
        What to do today — set in the arc of your block.
      </p>
    </div>
    <div v-if="plan && !showForm" class="flex items-center gap-1.5 shrink-0">
      <button
        type="button"
        class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink transition px-2 py-1 disabled:opacity-50 flex items-center gap-1"
        :disabled="refreshing"
        @click="refreshMatches"
      >
        <span :class="refreshing ? 'animate-spin inline-block' : ''">⟳</span>
        {{ refreshing ? 'Syncing…' : 'Sync progress' }}
      </button>
      <span class="text-mute-2 text-[11px]">·</span>
      <button
        type="button"
        class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink transition px-2 py-1"
        @click="regenerate"
      >
        Regenerate
      </button>
      <span class="text-mute-2 text-[11px]">·</span>
      <button
        type="button"
        class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-warn transition px-2 py-1"
        @click="archivePlan"
      >
        Archive
      </button>
    </div>
  </header>

  <p
    v-if="error"
    class="bg-card rounded-card-tight border border-warn/30 px-4 py-3 mb-4 text-[12.5px] font-mono text-warn"
  >
    {{ error }}
  </p>

  <p
    v-if="notice"
    class="bg-card rounded-card-tight border border-positive/30 px-4 py-3 mb-4 text-[12.5px] font-mono text-positive flex items-start justify-between gap-3"
  >
    <span>{{ notice }}</span>
    <button type="button" class="shrink-0 text-mute hover:text-ink" @click="notice = null">✕</button>
  </p>

  <!-- ─── Generator form ─── -->
  <UiCard v-if="showForm || !plan" tight class="mb-6">
    <div class="flex items-start justify-between mb-4">
      <div>
        <UiMonoLabel class="mb-1">{{ plan ? 'Regenerate' : 'Build your plan' }}</UiMonoLabel>
        <div class="font-display font-extrabold text-[22px] leading-tight tracking-tight">
          {{ plan ? 'Start over' : 'Periodised. Race-aware. Yours.' }}
        </div>
      </div>
      <button
        v-if="plan"
        type="button"
        class="text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink transition"
        @click="showForm = false"
      >
        Cancel
      </button>
    </div>
    <PlanGenerateForm
      :races="races"
      :generating="generating"
      :error="error"
      @submit="generate"
    />
  </UiCard>

  <!-- ─── Active plan: hybrid view ─── -->
  <template v-if="plan && !showForm">
    <!-- Past the last week: say so plainly and offer the next step. -->
    <section
      v-if="planFinished"
      class="card-raised p-5 md:p-6 mb-5 flex items-center justify-between gap-4 flex-wrap"
      aria-labelledby="plan-finished-title"
    >
      <div class="min-w-0">
        <h2 id="plan-finished-title" class="font-display font-extrabold text-[22px] leading-tight tracking-tight">
          This plan is complete
        </h2>
        <p class="text-[14px] text-mute mt-1 leading-relaxed max-w-xl">
          The last week ended {{ planEndLabel }}. You can still review it below. Build the next block to get
          today's sessions, targets and coaching back.
        </p>
      </div>
      <button
        type="button"
        class="shrink-0 rounded-full bg-ink text-bg px-5 py-2.5 text-[14px] font-semibold hover:opacity-90 transition focus-coral"
        @click="showForm = true"
      >
        Plan the next block
      </button>
    </section>

    <ReviewReflowBanner
      v-if="reflowVisible && reflow.proposal"
      :proposal="reflow.proposal"
      :blocked="reflow.blocked"
      :busy="reflowBusy"
      @apply="decideReflow('apply')"
      @dismiss="decideReflow('dismiss')"
    />

    <ReviewWeekReviewCard v-if="reviewVisible && review" :review="review" />

    <!-- 1. WEEK HERO — planned overview of the selected week -->
    <div v-if="activeWeek" class="mb-5">
      <PlanWeekHero
        :week="activeWeek"
        :sessions="weekSessions"
        :logs="mergedLogs"
        :races="plan.races"
        :is-current="!planFinished && selectedWeek === currentWeekNumber"
      />
    </div>

    <!-- 2. THE ARC — block journey + load chart -->
    <div class="grid grid-cols-1 lg:grid-cols-[1.05fr_1fr] gap-3 mb-5">
      <PlanWeekBlockJourney
        :weeks="plan.weeks"
        :races="plan.races"
        :selected-week-number="selectedWeek"
        :current-week-number="currentWeekNumber"
        :finished="planFinished"
        @select="selectWeek"
      />
      <PlanLoadChart
        :weeks="plan.weeks"
        :sessions="plan.sessions"
        :logs="mergedLogs"
        :races="plan.races"
        :selected-week-number="selectedWeek"
        :current-week-number="currentWeekNumber"
        @select="selectWeek"
      />
    </div>

    <!-- 3. WEEK — switcher, strip, day detail -->
    <PlanWeekSwitcher
      class="mb-3"
      :weeks="plan.weeks"
      :selected-week-number="selectedWeek"
      :current-week-number="currentWeekNumber"
      :finished="planFinished"
      @select="selectWeek"
    />

    <div v-if="activeWeek" class="space-y-3 mb-5">
      <div class="flex items-center justify-between gap-3 mb-0.5">
        <UiMonoLabel>Week at a glance</UiMonoLabel>
        <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2 hidden sm:inline">Tap a day to focus it below</span>
      </div>
      <PlanWeekBoard
        :week-start-date="activeWeek.weekStartDate"
        :sessions="weekSessions"
        :logs="mergedLogs"
        :focused-day="focusedDay"
        :start-ctl="form?.ctl"
        :start-atl="form?.atl"
        :neighbor-sessions="neighborSessions"
        :plan-start-date="plan.startDate"
        :plan-end-date="plan.endDate"
        :is-race-week="isRaceWeek"
        @focus="(d) => (focusedDay = d)"
        @move="moveSession"
        @move-across-week="moveAcrossWeek"
      />
      <PlanWeekDayDetail
        :day-of-week="focusedDay"
        :date-iso="focusedDayDate"
        :sessions="focusedDaySessions"
        :logs="plan.logs"
        :matches="reconciliation"
        :pushing-id="pushingId"
        @open-log="openLogDialog"
        @quick-mark="quickMark"
        @clear-log="(s) => deleteLog(s)"
        @open-edit="openEditDialog"
        @delete-session="deleteSession"
        @open-add-session="openAddDialog"
        @push-session="pushSession"
        @accept-match="acceptMatch"
        @reject-match="rejectMatch"
      />
    </div>

    <!-- 4. END-OF-WEEK — check-in + coach notes side by side -->
    <div v-if="activeWeek" class="grid grid-cols-1 md:grid-cols-2 gap-3 mb-8">
      <PlanWeekWeeklyCheckinCard
        :week-number="selectedWeek"
        :checkin="activeCheckin"
        @open="openCheckin"
      />
      <div
        v-if="activeWeek.notes"
        class="bg-card border border-line rounded-card-tight p-5"
      >
        <UiMonoLabel class="mb-2">Coach notes</UiMonoLabel>
        <p class="text-[12.5px] text-ink-2 leading-relaxed italic">{{ activeWeek.notes }}</p>
      </div>
      <div
        v-else
        class="bg-card border border-line border-dashed rounded-card-tight p-5"
      >
        <UiMonoLabel class="mb-2">Coach notes</UiMonoLabel>
        <p class="text-[12.5px] text-mute leading-relaxed">
          No specific notes for this week — focus on the session structure above.
        </p>
      </div>
    </div>
  </template>

  <p v-if="loading" class="text-center text-[12.5px] text-mute py-10">Loading…</p>

  <!-- ─── Dialogs ─── -->
  <PlanSessionLogDialog
    :open="logDialog.open"
    :session="logDialog.session"
    :existing="logDialogExisting"
    @close="logDialog = { open: false, session: null }"
    @submit="submitLogDialog"
    @clear="clearLogFromDialog"
  />
  <PlanWeeklyCheckinDialog
    :open="checkinDialog.open"
    :week-number="checkinDialog.weekNumber"
    :week-focus="checkinDialogWeek?.focus ?? null"
    :week-start-date="checkinDialogWeek?.weekStartDate ?? null"
    :existing="checkinDialogExisting"
    @close="checkinDialog = { open: false, weekNumber: null }"
    @submit="submitCheckin"
  />
  <PlanCustomSessionDialog
    :open="editDialog.open"
    :existing="editDialog.session"
    :week-number="editDialog.weekNumber"
    :default-day-of-week="editDialog.defaultDay"
    @close="editDialog = { open: false, session: null, weekNumber: null, defaultDay: 1 }"
    @submit-create="submitCreate"
    @submit-override="submitOverride"
    @clear-override="clearOverride"
  />
</template>
