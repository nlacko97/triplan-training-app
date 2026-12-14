<script setup lang="ts">
/**
 * /plan — what matters, nothing else.
 *
 *   Header: the selected week's focus and note; sync + one ⋯ menu for the rest
 *           (re-plan with AI, add session, check-in, new plan, archive).
 *   1. PlanFocusDay — the focused day (today by default) beside readiness.
 *   2. PlanWeekBoard — the week; drag to move. Done cards carry the review
 *      engine's verdict, unplanned workouts show as dashed chips; tap a day to
 *      focus it. Phones get one row per day.
 *   3. PlanRibbonSeason (every week, tap to open) + PlanRibbonLastWeek.
 *
 * Plan generation shows in place of all this when there is no plan or the user
 * starts a new one.
 */
import {
  PHASE_LABELS,
  sessionLogKey,
  type ApiPlan,
  type ApiPlanSession,
  type ApiSessionLogEntry,
  type ApiSessionMatch,
  type ApiWeeklyCheckinEntry,
  type PlanGenerationInput,
} from '~~/shared/schemas/plan'
import { addDaysIso, isHighIntensity, isoDayOfWeek, STACKING_CODES, type RuleIssue } from '~~/shared/planRules'
import { fallbackVerdict, outcomeVerdict, type Verdict } from '~/utils/plan-outcome'
import { toDayRaces } from '~/utils/races'
import type {
  CustomSessionCreateInput,
  CustomSessionPayload,
  SessionLogInput,
  WeeklyCheckinInput,
} from '~~/shared/schemas/sessionLog'

import type {
  ExtraWorkout,
  ReflowProposal,
  SessionOutcome,
  WeeklyReviewDto,
} from '~~/server/services/review/types'

definePageMeta({ middleware: 'auth' })

type RaceRow = {
  id: number
  name: string
  distance: string
  customDistances: { swimKm?: number; bikeKm?: number; runKm?: number } | null
  raceDate: string
  location: string | null
}

const route = useRoute()
const router = useRouter()
const api = useApi()
const { confirm } = useConfirm()

// Cached across navigation: coming back shows the last plan at once while it refreshes.
const plan = usePageCache<ApiPlan | null>('plan:plan', () => null)
const races = usePageCache<RaceRow[]>('plan:races', () => [])
/** A first load finished (now or on an earlier visit). Until then the page is a skeleton, never the generator form. */
const loaded = usePageCache('plan:loaded', () => false)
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
    if (p.plan) pickWeek(p.plan)
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Failed to load plan.'
  } finally {
    loading.value = false
    loaded.value = true
  }
}

/** The week (from `?week=`, else the current one) and the day to show for a freshly loaded plan. */
function pickWeek(p: ApiPlan) {
  const today = localTodayIso()
  const current =
    findCurrentPlanWeek(p.weeks, today) ??
    (isPlanFinished(p.weeks, today) ? p.weeks[p.weeks.length - 1] : p.weeks[0])

  const initial = Number(route.query.week)
  selectedWeek.value =
    route.query.focus !== 'today' && Number.isInteger(initial) && p.weeks.some((w) => w.weekNumber === initial)
      ? initial
      : current?.weekNumber ?? 1

  const week = p.weeks.find((w) => w.weekNumber === selectedWeek.value)
  if (week) {
    const start = new Date(`${week.weekStartDate}T00:00:00Z`)
    const days = Math.floor((new Date(`${today}T00:00:00Z`).getTime() - start.getTime()) / 86_400_000)
    focusedDay.value = days >= 0 && days <= 6 ? days + 1 : 1
  }
}
// A cached plan from an earlier visit shows at once on the right week; load() refreshes it.
if (plan.value) pickWeek(plan.value)
// Never awaited: navigation shows the page at once and the plan fills in.
const firstLoad = load()

/** `?focus=today` (command palette): jump to the current week + today's day. */
function applyFocusQuery() {
  if (route.query.focus !== 'today' || !plan.value) return
  selectWeek(currentWeekNumber.value)
  const rest = { ...route.query }
  delete rest.focus
  router.replace({ query: { ...rest, week: String(currentWeekNumber.value) } })
}
firstLoad.then(applyFocusQuery)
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
/** The selected week isn't over: it can take drafts (AI fill, or Claude's drafts and changes). */
const weekOpen = computed(() => !!activeWeek.value && addDaysIso(activeWeek.value.weekStartDate, 6) >= localTodayIso())
/** Weeks can be drafted in the app when the plan has an outline (rolling or AI-generated). */
const canFillWeek = computed(() => plan.value?.fillMode === 'rolling' || plan.value?.generatedBy === 'ai')
async function onWeekFilled(message: string) {
  notice.value = message
  await load()
}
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
/** Every race the athlete has (priority from this plan's goals), for the board and the focused day. */
const dayRaces = computed(() => toDayRaces(races.value, plan.value?.races ?? []))
const weekRaces = computed(() => {
  const w = activeWeek.value
  if (!w) return []
  const end = addDaysIso(w.weekStartDate, 6)
  return dayRaces.value.filter((r) => r.date >= w.weekStartDate && r.date <= end)
})
const focusedRaces = computed(() => dayRaces.value.filter((r) => r.date === focusedDayDate.value))
const activeCheckin = computed<ApiWeeklyCheckinEntry | null>(() =>
  plan.value?.checkins[String(selectedWeek.value)] ?? null,
)

/* ─────────────── selected week: outcomes from the review engine ─────────────── */

/** The review engine's verdict on every session of the selected week (live for an open week). */
const weekReview = ref<WeeklyReviewDto | null>(null)
let weekReviewSeq = 0
async function loadWeekReview() {
  const week = activeWeek.value
  const seq = ++weekReviewSeq
  if (!plan.value || !week || week.weekStartDate > localTodayIso()) {
    weekReview.value = null
    return
  }
  try {
    const res = await api<{ review: WeeklyReviewDto | null }>(`/api/plan/review/${week.weekNumber}`)
    if (seq === weekReviewSeq) weekReview.value = res.review
  } catch {
    if (seq === weekReviewSeq) weekReview.value = null
  }
}
onMounted(loadWeekReview)
watch(selectedWeek, loadWeekReview)
// Logs and matches change the verdicts (manual Done / Skip, accepted matches, reloads).
watch(() => [plan.value?.logs, plan.value?.reconciliation], loadWeekReview)

const weekOutcomes = computed<Record<number, SessionOutcome>>(() => {
  const out: Record<number, SessionOutcome> = {}
  if (weekReview.value?.weekNumber !== selectedWeek.value) return out
  for (const o of weekReview.value.metrics.sessions) out[o.sessionId] = o
  return out
})
const weekVerdicts = computed<Record<number, Verdict>>(() => {
  const today = localTodayIso()
  const out: Record<number, Verdict> = {}
  for (const s of weekSessions.value) {
    const log = plan.value?.logs[sessionLogKey(s.sessionKey, s.weekNumber)]
    const o = weekOutcomes.value[s.id]
    out[s.id] = o ? outcomeVerdict(o, log) : fallbackVerdict(s, mergedLogs.value[sessionLogKey(s.sessionKey, s.weekNumber)], today)
  }
  return out
})
const weekExtras = computed<ExtraWorkout[]>(() =>
  weekReview.value?.weekNumber === selectedWeek.value ? weekReview.value.metrics.extras : [],
)
const focusedExtras = computed(() => weekExtras.value.filter((e) => e.date === focusedDayDate.value))
const weekMetrics = computed(() => (weekReview.value?.weekNumber === selectedWeek.value ? weekReview.value.metrics : null))

/* ─────────────── page chrome: menu, re-plan, check-in, pairing ─────────────── */

const menuOpen = ref(false)
const fillOpen = ref(false)
watch(selectedWeek, () => {
  fillOpen.value = false
})

/** One line above the board: time done, key sessions, adherence (review engine first). */
const weekSummary = computed(() => {
  const training = weekSessions.value.filter((s) => s.type !== 'rest')
  let doneMin = weekExtras.value.reduce((a, e) => a + e.durationMin, 0)
  let keyTotal = 0
  let keyDone = 0
  for (const s of training) {
    const v = weekVerdicts.value[s.id] ?? 'pending'
    const o = weekOutcomes.value[s.id]
    const log = mergedLogs.value[sessionLogKey(s.sessionKey, s.weekNumber)]
    doneMin += o?.actualMin ?? log?.actualDurationMin ?? (v === 'hit' || v === 'over' ? (s.durationMin ?? 0) : 0)
    if (o?.isKey ?? isHighIntensity(s)) {
      keyTotal++
      if (v === 'hit' || v === 'over') keyDone++
    }
  }
  return {
    doneMin,
    plannedMin: training.reduce((a, s) => a + (s.durationMin ?? 0), 0),
    keyTotal,
    keyDone,
    pct: weekMetrics.value?.compliance.overall.pct ?? null,
  }
})

/** Pair a synced workout with a session by hand, then re-read the plan (the review follows). */
async function pairSession(session: ApiPlanSession, workoutId: string) {
  error.value = null
  try {
    await api(`/api/plan/sessions/${session.id}/pair`, { method: 'POST', body: { workoutId } })
    await load()
    notice.value = `Paired with “${session.title}”.`
  } catch (e) {
    error.value = extractError(e)
  }
}

const focusEl = ref<HTMLElement | null>(null)
function focusDay(day: number) {
  focusedDay.value = day
  // On a phone the day card is above the fold's end: bring it back into view.
  if (import.meta.client && window.innerWidth < 1024) {
    nextTick(() => focusEl.value?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }
}

/** Ask for the check-in at the end of the current week (Sat–Sun) or on Monday for the week just gone. */
const checkinPrompt = computed<number | null>(() => {
  if (!plan.value || planFinished.value) return null
  const dow = isoDayOfWeek(localTodayIso())
  const wk = dow === 1 ? currentWeekNumber.value - 1 : dow >= 6 ? currentWeekNumber.value : null
  if (wk == null || wk < 1 || selectedWeek.value !== currentWeekNumber.value) return null
  return plan.value.checkins[String(wk)] ? null : wk
})
function openCheckinFor(weekNumber: number) {
  checkinDialog.value = { open: true, weekNumber }
}

/* ─────────────── weekly review + reflow + board context ─────────────── */

const review = ref<WeeklyReviewDto | null>(null)
const reflow = ref<{ proposal: ReflowProposal | null; blocked: Array<{ title: string; reasons: string[] }> }>({
  proposal: null,
  blocked: [],
})
const reflowBusy = ref(false)
/** The week board's form strip: start + real/outline days (services/plan/weekForm.ts). */
type WeekForm = {
  weekStart: string
  seed: { ctl: number; atl: number } | null
  seedBasis: 'actual' | 'projected' | null
  loadByDate: Record<string, number>
  outlineLoad: number | null
}
const weekForm = ref<WeekForm | null>(null)
async function loadWeekForm() {
  const start = activeWeek.value?.weekStartDate
  if (!start) return
  try {
    const r = await api<WeekForm>('/api/plan/week-form', { query: { weekStart: start } })
    // A slow answer for a week the athlete already left is dropped.
    if (activeWeek.value?.weekStartDate === r.weekStart) weekForm.value = r
  } catch {
    weekForm.value = null
  }
}
const boardForm = computed(() =>
  weekForm.value && weekForm.value.weekStart === activeWeek.value?.weekStartDate ? weekForm.value : null,
)

async function loadExtras() {
  if (!plan.value) return
  // Each is optional garnish: a failure must never break the plan page.
  const [rv, rf] = await Promise.allSettled([
    api<{ review: WeeklyReviewDto | null }>('/api/plan/review/last'),
    api<{ proposal: ReflowProposal | null; blocked: Array<{ title: string; reasons: string[] }> }>('/api/plan/reflow'),
    loadWeekForm(),
  ])
  review.value = rv.status === 'fulfilled' ? rv.value.review : null
  reflow.value =
    rf.status === 'fulfilled' ? { proposal: rf.value.proposal, blocked: rf.value.blocked ?? [] } : { proposal: null, blocked: [] }
}
onMounted(() => firstLoad.then(loadExtras))
// Another week picked, or the plan reloaded after a move/fill: re-seed the strip.
watch(
  () => [activeWeek.value?.weekStartDate, plan.value] as const,
  () => {
    if (import.meta.client) loadWeekForm()
  },
)

// Only a *completed* week gets the one-liner, and only next to the current week.
const lastWeekVisible = computed(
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
    const res = await api<{ warnings?: string[]; warningIssues?: RuleIssue[] }>(`/api/plan/sessions/${sessionId}/move`, {
      method: 'PUT',
      body: { newDate },
    })
    showMoveWarnings(res)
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

/** The board already showed hard-day stacking in its own toast; the rest goes in the notice. */
function showMoveWarnings(res: { warnings?: string[]; warningIssues?: RuleIssue[] }) {
  const rest = res.warningIssues
    ? res.warningIssues.filter((i) => !STACKING_CODES.has(i.code)).map((i) => i.message)
    : (res.warnings ?? [])
  if (rest.length) notice.value = rest.join(' ')
}

/** Drop on the board's ‹ / › edge zones: the session lands in another week. */
async function moveAcrossWeek(sessionId: number, newDate: string) {
  error.value = null
  try {
    const res = await api<{ warnings?: string[]; warningIssues?: RuleIssue[] }>(`/api/plan/sessions/${sessionId}/move`, {
      method: 'PUT',
      body: { newDate },
    })
    showMoveWarnings(res)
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
  <!-- ─── Header: the week's focus, plus one menu for everything else ─── -->
  <header class="pt-5 pb-4 flex items-start justify-between gap-4">
    <div class="min-w-0">
      <p class="text-[11px] font-mono uppercase tracking-mono text-mute-2 flex items-center gap-2 flex-wrap">
        <template v-if="plan && activeWeek && !showForm">
          <span>Week {{ activeWeek.weekNumber }} of {{ plan.weeks.length }}</span>
          <span aria-hidden="true">·</span>
          <span>{{ PHASE_LABELS[activeWeek.phase] }}</span>
          <span v-if="selectedWeek === currentWeekNumber && !planFinished" class="inline-flex items-center gap-1 text-accent">
            <span class="w-1.5 h-1.5 rounded-full bg-accent" aria-hidden="true" />This week
          </span>
          <button
            v-else-if="!planFinished"
            type="button"
            class="text-mute hover:text-ink underline underline-offset-2 transition rounded focus-coral"
            @click="selectWeek(currentWeekNumber)"
          >
            Back to this week
          </button>
        </template>
        <template v-else>Plan</template>
      </p>
      <h1 class="font-display font-extrabold text-[24px] md:text-[32px] leading-[1.05] tracking-tight mt-1.5">
        {{ plan && activeWeek && !showForm ? (activeWeek.focus || `Week ${activeWeek.weekNumber}`) : 'Training plan' }}
      </h1>
      <p v-if="plan && activeWeek?.notes && !showForm" class="text-[13px] text-mute mt-1.5 leading-relaxed max-w-3xl line-clamp-2">
        {{ activeWeek.notes }}
      </p>
    </div>

    <div v-if="plan && !showForm" class="relative shrink-0 flex items-center gap-1">
      <button
        type="button"
        class="w-9 h-9 rounded-full border border-line text-mute hover:text-ink hover:border-ink transition flex items-center justify-center focus-coral disabled:opacity-50"
        :disabled="refreshing"
        :aria-label="refreshing ? 'Syncing' : 'Sync with your watch'"
        :title="refreshing ? 'Syncing…' : 'Check for synced workouts'"
        @click="refreshMatches"
      >
        <span :class="refreshing ? 'animate-spin inline-block' : ''" aria-hidden="true">⟳</span>
      </button>
      <button
        type="button"
        class="w-9 h-9 rounded-full border border-line text-mute hover:text-ink hover:border-ink transition flex items-center justify-center focus-coral"
        aria-label="Plan actions"
        aria-haspopup="menu"
        :aria-expanded="menuOpen"
        @click="menuOpen = !menuOpen"
        @keydown.escape="menuOpen = false"
      >
        <svg viewBox="0 0 24 24" class="w-4 h-4" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="19" cy="12" r="1.7" /></svg>
      </button>
      <div
        v-if="menuOpen"
        role="menu"
        class="absolute right-0 top-11 z-30 w-56 bg-card border border-line rounded-card-tight shadow-lg overflow-hidden py-1"
        @click="menuOpen = false"
        @keydown.escape="menuOpen = false"
      >
        <button v-if="weekOpen && canFillWeek" type="button" role="menuitem" class="menu-item" @click="fillOpen = true">Re-plan week with AI</button>
        <button type="button" role="menuitem" class="menu-item" @click="openAddDialog(focusedDay)">Add session</button>
        <button type="button" role="menuitem" class="menu-item" @click="openCheckin">{{ activeCheckin ? 'Edit' : 'Add' }} week check-in</button>
        <div class="my-1 border-t border-line" role="separator" />
        <button type="button" role="menuitem" class="menu-item" @click="regenerate">Start a new plan</button>
        <button type="button" role="menuitem" class="menu-item text-danger" @click="archivePlan">Archive plan</button>
      </div>
    </div>
  </header>

  <p
    v-if="error"
    class="bg-card rounded-card-tight border border-warn/30 px-4 py-3 mb-4 text-[12.5px] font-mono text-warn"
    role="alert"
  >
    {{ error }}
  </p>

  <p
    v-if="notice"
    class="bg-card rounded-card-tight border border-positive/30 px-4 py-3 mb-4 text-[12.5px] font-mono text-positive flex items-start justify-between gap-3"
  >
    <span>{{ notice }}</span>
    <button type="button" class="shrink-0 text-mute hover:text-ink" aria-label="Dismiss" @click="notice = null">✕</button>
  </p>

  <!-- ─── Generator form ─── -->
  <div v-if="!loaded" class="space-y-4" role="status" aria-label="Loading your plan">
    <UiSkeleton class="h-11" />
    <div class="hidden md:grid grid-cols-7 gap-2">
      <UiSkeleton v-for="i in 7" :key="i" class="h-[260px]" />
    </div>
    <div class="md:hidden space-y-2">
      <UiSkeleton v-for="i in 3" :key="i" class="h-[88px]" />
    </div>
    <UiSkeleton class="h-[200px]" />
  </div>

  <UiCard v-else-if="showForm || !plan" tight class="mb-6">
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

  <!-- ─── Active plan ─── -->
  <template v-if="plan && !showForm">
    <section
      v-if="planFinished"
      class="card-raised p-5 md:p-6 mb-4 flex items-center justify-between gap-4 flex-wrap"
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

    <!-- Drafts from Claude always show; the re-plan form only when asked for (or the week is empty). -->
    <PlanWeekFill
      v-if="weekOpen && activeWeek"
      :key="`fill-${activeWeek.weekNumber}-${fillOpen}`"
      class="mb-4"
      :week="activeWeek"
      :has-sessions="weekSessions.length > 0"
      :can-fill="canFillWeek"
      :quiet="!fillOpen && weekSessions.length > 0"
      :open="fillOpen"
      @accepted="onWeekFilled"
      @close="fillOpen = false"
    />

    <!-- Week check-in, only around the end of the week -->
    <div
      v-if="checkinPrompt != null"
      class="mb-4 rounded-card-tight border border-line bg-card px-4 py-3 flex items-center justify-between gap-3 flex-wrap"
    >
      <p class="text-[13px] text-ink-2">How did week {{ checkinPrompt }} feel? Thirty seconds helps the coach plan the next one.</p>
      <button
        type="button"
        class="rounded-full border border-line px-3.5 py-1.5 text-[12px] font-semibold hover:border-ink transition focus-coral"
        @click="openCheckinFor(checkinPrompt)"
      >
        Check in
      </button>
    </div>

    <template v-if="activeWeek">
      <!-- 1. The focused day: today, unless another day is picked below -->
      <div ref="focusEl" class="mb-4 scroll-mt-4">
        <PlanFocusDay
          :date-iso="focusedDayDate"
          :sessions="focusedDaySessions"
          :races="focusedRaces"
          :logs="plan.logs"
          :matches="reconciliation"
          :outcomes="weekOutcomes"
          :verdicts="weekVerdicts"
          :extras="focusedExtras"
          :pushing-id="pushingId"
          @open-log="openLogDialog"
          @quick-mark="quickMark"
          @clear-log="(s) => deleteLog(s)"
          @open-edit="openEditDialog"
          @delete-session="deleteSession"
          @open-add-session="openAddDialog(focusedDay)"
          @push-session="pushSession"
          @accept-match="acceptMatch"
          @reject-match="rejectMatch"
          @readiness-changed="load"
          @pair="pairSession"
          @unpair="rejectMatch"
        />
      </div>

      <!-- 2. The week: drag a session to move it -->
      <section class="card-raised p-3 md:p-5 mb-4" aria-labelledby="week-h">
        <div class="flex items-baseline justify-between gap-3 mb-3 px-1 md:px-0 flex-wrap">
          <h2 id="week-h" class="text-[11px] font-mono uppercase tracking-mono text-mute">This week</h2>
          <p class="text-[12px] font-mono text-mute tnum">
            {{ fmtMinutes(weekSummary.doneMin) }} of {{ fmtMinutes(weekSummary.plannedMin) }}
            · {{ weekSummary.keyDone }}/{{ weekSummary.keyTotal }} key
            <template v-if="weekSummary.pct != null">
              · <span :style="{ color: weekSummary.pct >= 85 ? 'var(--positive)' : weekSummary.pct >= 65 ? 'var(--warn)' : 'var(--danger)' }">{{ weekSummary.pct }}% adherence</span>
            </template>
          </p>
        </div>
        <PlanWeekBoard
          :week-start-date="activeWeek.weekStartDate"
          :sessions="weekSessions"
          :logs="mergedLogs"
          :focused-day="focusedDay"
          :seed-load="boardForm?.seed ?? null"
          :load-overrides="boardForm?.loadByDate ?? null"
          :form-basis="boardForm?.seedBasis ?? null"
          :outline-load="boardForm?.outlineLoad ?? null"
          :races="weekRaces"
          :neighbor-sessions="neighborSessions"
          :plan-start-date="plan.startDate"
          :plan-end-date="plan.endDate"
          :is-race-week="isRaceWeek"
          :verdicts="weekVerdicts"
          :extras="weekExtras"
          @focus="focusDay"
          @move="moveSession"
          @move-across-week="moveAcrossWeek"
        />
      </section>
    </template>

    <!-- 3. How last week went, on its own row, then the season -->
    <PlanRibbonLastWeek v-if="lastWeekVisible && review" :review="review" />
    <div class="mb-8">
      <PlanRibbonSeason
        :weeks="plan.weeks"
        :sessions="plan.sessions"
        :logs="mergedLogs"
        :races="plan.races"
        :selected-week-number="selectedWeek"
        :current-week-number="currentWeekNumber"
        :finished="planFinished"
        @select="selectWeek"
      />
    </div>
  </template>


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

<style scoped>
.menu-item {
  @apply w-full text-left px-3.5 py-2 text-[13px] hover:bg-bg transition;
}
</style>
