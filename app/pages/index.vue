<script setup lang="ts">
/**
 * Home: one screen that answers "what do I do today, and am I OK?".
 *
 *   - Header: date, greeting, next race countdown
 *   - Today card: today's sessions with a check button (or rest / no plan /
 *     set-up), readiness as one pill
 *   - Readiness adjustment, only when the engine proposes a change
 *   - "For you": week drafts, coach suggestions, threshold updates,
 *     unanswered debriefs, profile gaps, one coach nudge — each a row that
 *     links to the page that handles it
 *   - This week, latest activity, fitness trend
 *
 * Plan, progress and recent activities load during SSR (the hero needs
 * them); the other glance data loads on the client behind skeletons.
 */
import { refreshOnboardingState, useOnboardingState, isStepDone, stepOrder, stepLabels } from '~/composables/useOnboarding'
import {
  computeReadiness,
  readinessState,
  READINESS_HISTORY_DAYS,
  type ReadinessDetail,
} from '~/composables/useReadiness'
import {
  sessionLogKey,
  PHASE_LABELS,
  type ApiPlan,
  type ApiPlanSession,
  type ApiSessionLogEntry,
} from '~~/shared/schemas/plan'
import type { ApiWeekDraft } from '~~/shared/schemas/weekDraft'
import type { ApiDebrief } from '~~/shared/schemas/debrief'
import type { CoachThreadSummary } from '~~/shared/schemas/coach'
import type { ApiActivity, ApiWellness } from '~~/shared/types/activity'
import { addDaysIso } from '~~/shared/planRules'
import type { RatioZone } from '~~/shared/loadRatio'
import { METRIC_LABEL, formatThreshold, type ThresholdSuggestion } from '~/components/thresholds/format'
import { fmtHours, type InboxItem, type WeekDay, type WeekDayItem } from '~/components/home/format'
import { useFriendsSummary } from '~/components/friends/data'

definePageMeta({ middleware: 'auth' })
useHead({ title: 'Home' })

type AcwrZone = RatioZone
type RaceProgress = {
  raceId: number
  raceName: string
  raceDate: string
  priority: 'A' | 'B' | 'C'
  daysOut: number
}
type Adherence = {
  weekNumber: number
  plannedHours: number
  actualHours: number
  adherencePct: number | null
  status: 'on_target' | 'over' | 'under' | 'missed' | 'unscored'
}
type Progress = {
  raceProgress: RaceProgress[]
  weeklyAdherence: Adherence[]
  trainingStatus: { acwrZone: AcwrZone; headline: string }
  /** Server-computed readiness (shared/readiness.ts), preferred over the client fallback. */
  readinessNow?: ReadinessDetail | null
}
type FormPoint = { date: string; ctl: number | null; tsb: number | null; projected: boolean }

const user = useCurrentUser()
const onboarding = useOnboardingState()
const api = useApi()
// Cached across navigation: coming back to Home shows the last data at once and refreshes behind it.
const plan = usePageCache<ApiPlan | null>('home:plan', () => null)
const progress = usePageCache<Progress | null>('home:progress', () => null)
const wellness = usePageCache<ApiWellness[]>('home:wellness', () => [])
const activities = usePageCache<ApiActivity[]>('home:activities', () => [])
/** The first core load has finished (or a cached one exists): until then the left column is a skeleton. */
const coreLoaded = usePageCache('home:coreLoaded', () => false)

const todayIso = localTodayIso()

/* ── data loading with per-source error states (no silent failures) ── */
type LoadKey = 'plan' | 'progress' | 'wellness'
const LOAD_LABELS: Record<LoadKey, string> = {
  plan: 'your plan',
  progress: 'training stats',
  wellness: 'wellness data',
}
const loadErrors = ref<Partial<Record<LoadKey, string>>>({})
const actionError = ref<string | null>(null)
const retrying = ref(false)

function errorMessage(e: unknown, fallback: string): string {
  if (typeof e === 'object' && e !== null && 'data' in e) {
    const data = (e as { data?: { statusMessage?: string; message?: string } }).data
    if (data?.statusMessage) return data.statusMessage
    if (data?.message) return data.message
  }
  return e instanceof Error && e.message ? e.message : fallback
}

async function track(key: LoadKey, run: () => Promise<void>) {
  try {
    await run()
    const next = { ...loadErrors.value }
    delete next[key]
    loadErrors.value = next
  } catch (e) {
    loadErrors.value = { ...loadErrors.value, [key]: errorMessage(e, `Couldn't load ${LOAD_LABELS[key]}.`) }
  }
}

function loadCore() {
  return Promise.all([
    refreshOnboardingState().catch(() => null),
    // Optional: drives the week strip and latest card, and tells a Garmin-only
    // or imported athlete apart from a brand-new one.
    api<{ activities: ApiActivity[] }>('/api/activities', { query: { limit: 40 } })
      .then((r) => (activities.value = r.activities))
      .catch(() => null),
    track('plan', async () => {
      plan.value = (await api<{ plan: ApiPlan | null }>('/api/plan/active')).plan
    }),
    track('progress', async () => {
      progress.value = await api<Progress>('/api/stats/progress')
    }).then(() => {
      // Readiness comes from /api/stats/progress; only pull raw wellness to
      // compute it client-side when the server didn't provide it.
      if (progress.value?.readinessNow) {
        const next = { ...loadErrors.value }
        delete next.wellness
        loadErrors.value = next
        return
      }
      return track('wellness', async () => {
        const r = await api<{ entries: ApiWellness[] }>('/api/wellness', {
          query: { from: addDaysIso(todayIso, -READINESS_HISTORY_DAYS), to: todayIso },
        })
        wellness.value = r.entries.slice().sort((a, b) => (a.date < b.date ? -1 : 1))
      })
    }),
  ])
}

/* ── glance data: client-only, each source optional ── */
const extrasLoaded = usePageCache('home:extrasLoaded', () => false)
const debriefs = usePageCache<ApiDebrief[]>('home:debriefs', () => [])
const formSeries = usePageCache<FormPoint[]>('home:formSeries', () => [])
const thresholds = usePageCache<ThresholdSuggestion[]>('home:thresholds', () => [])
const pendingCoachActions = usePageCache('home:pendingCoachActions', () => 0)
const drafts = usePageCache<ApiWeekDraft[]>('home:drafts', () => [])

async function loadExtras() {
  const wk = currentWeek.value?.weekNumber
  const draftWeeks = wk ? [wk, wk + 1].filter((n) => plan.value!.weeks.some((w) => w.weekNumber === n)) : []
  const [debs, summary, thr, threads, ...drs] = await Promise.allSettled([
    api<{ debriefs: ApiDebrief[] }>('/api/debriefs/recent'),
    api<{ form: FormPoint[] }>('/api/stats/summary', { query: { days: 42 } }),
    api<{ suggestions: ThresholdSuggestion[] }>('/api/thresholds'),
    api<{ threads: CoachThreadSummary[] }>('/api/coach/threads'),
    ...draftWeeks.map((n) => api<{ draft: ApiWeekDraft | null }>(`/api/plan/weeks/${n}/draft`)),
  ])
  debriefs.value = debs.status === 'fulfilled' ? debs.value.debriefs : []
  formSeries.value = summary.status === 'fulfilled' ? summary.value.form : []
  thresholds.value = thr.status === 'fulfilled' ? thr.value.suggestions : []
  pendingCoachActions.value =
    threads.status === 'fulfilled' ? threads.value.threads.reduce((n, t) => n + t.pendingActionCount, 0) : 0
  drafts.value = drs.flatMap((r) => (r.status === 'fulfilled' && r.value.draft ? [r.value.draft] : []))
  extrasLoaded.value = true
}

/** Re-pull the plan after the readiness card applies / undoes an adjustment. */
async function reloadPlan() {
  await track('plan', async () => {
    plan.value = (await api<{ plan: ApiPlan | null }>('/api/plan/active')).plan
  })
}

const failedSources = computed(() => (Object.keys(loadErrors.value) as LoadKey[]).map((k) => LOAD_LABELS[k]))

async function retryLoad() {
  if (retrying.value) return
  retrying.value = true
  try {
    await loadCore()
    await loadExtras()
  } finally {
    retrying.value = false
  }
}

// Never awaited: the page renders at once (skeletons, or the cached data) and fills in.
loadCore()
  .then(() => (coreLoaded.value = true))
  .then(loadExtras)

/* ── header ── */
const now = new Date()
const dateLabel = now.toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long' })
const firstName = computed(() => user.value?.name?.split(' ')[0] ?? 'there')
const greeting = (() => {
  const h = now.getHours()
  if (h < 5) return 'Hello'
  if (h < 12) return 'Good morning'
  if (h < 18) return 'Good afternoon'
  return 'Good evening'
})()
const nextRace = computed(() => (progress.value?.raceProgress ?? []).find((r) => r.daysOut >= 0) ?? null)

/* ── readiness ── */
const readinessNow = computed(() => progress.value?.readinessNow ?? null)
const readiness = computed<number | null>(() => {
  if (readinessNow.value) return readinessNow.value.score
  return computeReadiness(wellness.value)
})
const readinessStaleDays = computed(() =>
  readinessNow.value?.isStale ? Math.max(1, readinessNow.value.daysStale) : null,
)
const rstate = computed(() => readinessState(readiness.value))

/* ── plan: today, this week ── */
const currentWeek = computed(() => (plan.value ? findCurrentPlanWeek(plan.value.weeks, todayIso) : null))
const hasSource = computed(() => !!onboarding.value && isStepDone(onboarding.value, 'connect'))
/** Has training data, even without a live connection (imported / test athletes). */
const hasData = computed(() => hasSource.value || activities.value.length > 0)
const mode = computed<'plan' | 'finished' | 'none' | 'setup'>(() => {
  if (plan.value) return isPlanFinished(plan.value.weeks, todayIso) ? 'finished' : 'plan'
  return hasData.value ? 'none' : 'setup'
})

const todaySessions = computed(() =>
  (plan.value?.sessions ?? [])
    .filter((s) => s.scheduledDate === todayIso && s.type !== 'rest')
    .sort((a, b) => a.sessionKey.localeCompare(b.sessionKey)),
)

/* Display logs: overlay confident reconciliation matches as auto-completions. */
const mergedLogs = computed<Record<string, ApiSessionLogEntry>>(() => {
  if (!plan.value) return {}
  const out: Record<string, ApiSessionLogEntry> = { ...plan.value.logs }
  for (const [key, match] of Object.entries(plan.value.reconciliation ?? {})) {
    if (out[key]) continue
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
const logOf = (s: ApiPlanSession) => mergedLogs.value[sessionLogKey(s.sessionKey, s.weekNumber)] ?? null

const nextSession = computed(
  () =>
    (plan.value?.sessions ?? [])
      .filter((s) => s.type !== 'rest' && s.scheduledDate > todayIso && logOf(s)?.status !== 'completed')
      .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))[0] ?? null,
)

const weekStart = computed(() => {
  if (currentWeek.value && mode.value === 'plan') return currentWeek.value.weekStartDate
  const dow = new Date(`${todayIso}T00:00:00Z`).getUTCDay() || 7
  return addDaysIso(todayIso, 1 - dow)
})
const weekEnd = computed(() => addDaysIso(weekStart.value, 6))
const weekSessions = computed(() =>
  mode.value === 'plan'
    ? (plan.value?.sessions ?? []).filter(
        (s) => s.type !== 'rest' && s.scheduledDate >= weekStart.value && s.scheduledDate <= weekEnd.value,
      )
    : [],
)
const weekActivities = computed(() =>
  activities.value.filter((a) => a.date >= weekStart.value && a.date <= weekEnd.value),
)
const matchedIds = computed(() => {
  const ids = new Set<string>()
  for (const m of Object.values(plan.value?.reconciliation ?? {})) {
    if (m.primary) ids.add(m.primary.externalId)
    if (m.secondary) ids.add(m.secondary.externalId)
  }
  return ids
})

const weekDays = computed<WeekDay[]>(() =>
  Array.from({ length: 7 }, (_, i) => {
    const iso = addDaysIso(weekStart.value, i)
    const d = new Date(`${iso}T00:00:00Z`)
    const items: WeekDayItem[] = weekSessions.value
      .filter((s) => s.scheduledDate === iso)
      .sort((a, b) => a.sessionKey.localeCompare(b.sessionKey))
      .map((s) => {
        const st = logOf(s)?.status
        return {
          sport: s.type,
          state: st === 'completed' ? 'done' : st === 'skipped' ? 'skipped' : iso < todayIso ? 'missed' : 'planned',
        }
      })
    // Training the plan didn't have (or no plan at all) still counts.
    const doneSports = items.filter((x) => x.state === 'done').map((x) => x.sport)
    for (const a of weekActivities.value.filter((x) => x.date === iso && !matchedIds.value.has(x.externalId))) {
      const j = doneSports.indexOf(a.sport)
      if (j >= 0) doneSports.splice(j, 1)
      else items.push({ sport: a.sport, state: 'done' })
    }
    return {
      iso,
      letter: d.toLocaleDateString('en-US', { weekday: 'narrow', timeZone: 'UTC' }),
      dayNum: d.getUTCDate(),
      isToday: iso === todayIso,
      items,
    }
  }),
)
const weekDoneMin = computed(() =>
  weekActivities.value.reduce((n, a) => n + (a.movingTimeSec ?? a.durationSec ?? 0) / 60, 0),
)
const weekPlannedMin = computed(() =>
  weekSessions.value.length ? weekSessions.value.reduce((n, s) => n + (s.durationMin ?? 0), 0) : null,
)
const weekLabel = computed(() => {
  if (mode.value === 'plan' && currentWeek.value) {
    return `Wk ${currentWeek.value.weekNumber} · ${PHASE_LABELS[currentWeek.value.phase]}`
  }
  const fmt = (iso: string, opts: Intl.DateTimeFormatOptions) =>
    new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { ...opts, timeZone: 'UTC' })
  return `${fmt(weekStart.value, { month: 'short', day: 'numeric' })} – ${fmt(weekEnd.value, { day: 'numeric' })}`
})

/* ── latest activity ── */
const latest = computed(() => activities.value[0] ?? null)
const latestDebrief = computed(() => debriefs.value.find((d) => d.externalId === latest.value?.externalId) ?? null)

/* ── "For you" ── */
const incompleteSteps = computed(() =>
  stepOrder.filter((s) => {
    if (isStepDone(onboarding.value, s)) return false
    if (s === 'connect') return false // the set-up card asks for it; with data it's moot
    return !(mode.value === 'setup' && s === 'races')
  }),
)

const coachNudge = computed<string | null>(() => {
  const race = nextRace.value
  if (race && race.daysOut <= 14) {
    return `${race.raceName} is ${race.daysOut} day${race.daysOut === 1 ? '' : 's'} out. Want help with the taper and race-day pacing?`
  }
  const z = progress.value?.trainingStatus.acwrZone
  if (z === 'big_jump') return 'This week is a very big jump on your usual one. Ask me to reshuffle it if it is not a planned overload.'
  if (z === 'jump') return 'This week is a step up on your usual one. Want me to check whether it makes sense to keep pushing?'
  if (readiness.value !== null && readiness.value < 45) return 'Recovery markers are low. I can soften today’s session to keep adaptation on track.'
  const wk = currentWeek.value?.weekNumber
  const last = wk ? progress.value?.weeklyAdherence.find((a) => a.weekNumber === wk - 1) : null
  if (last?.status === 'missed') return 'Last week came in well under plan. Want me to rebalance the rest of the block?'
  return null
})

const friendsSummary = useFriendsSummary()
const inbox = computed<InboxItem[]>(() => {
  const out: InboxItem[] = []
  for (const d of drafts.value) {
    const edit = d.summary.kind === 'edit'
    const sunday = d.summary.trigger === 'sunday'
    out.push({
      key: `draft-${d.id}`,
      to: `/plan?week=${d.weekNumber}`,
      title: edit ? `Proposed change to week ${d.weekNumber}` : sunday ? 'Next week is ready' : `Week ${d.weekNumber} draft is ready`,
      detail: `${d.sessions.length} session${d.sessions.length === 1 ? '' : 's'} · ${fmtHours(d.summary.minutes)} h${d.source === 'coach' ? ' · from your coach' : ''}. Review it on the Plan page.`,
      tone: 'accent',
      icon: 'draft',
    })
  }
  if (pendingCoachActions.value > 0) {
    const n = pendingCoachActions.value
    out.push({
      key: 'coach-actions',
      to: '/coach',
      title: `${n} coach suggestion${n === 1 ? '' : 's'} waiting`,
      detail: 'Review and apply them in the coach chat.',
      tone: 'accent',
      icon: 'coach',
    })
  }
  const t = thresholds.value[0]
  if (t) {
    out.push({
      key: 'thresholds',
      to: '/settings/metrics',
      title: `${METRIC_LABEL[t.metric]}: ${formatThreshold(t.metric, t.currentValue)} → ${formatThreshold(t.metric, t.proposedValue)}`,
      detail:
        thresholds.value.length > 1
          ? `+${thresholds.value.length - 1} more threshold update${thresholds.value.length === 2 ? '' : 's'} to review`
          : 'Detected from your recent sessions. Review it.',
      tone: 'positive',
      icon: 'threshold',
    })
  }
  for (const d of debriefs.value) {
    if (d.feel || d.dismissed || d.externalId === latest.value?.externalId) continue
    out.push({
      key: `feel-${d.id}`,
      to: `/activities/${d.externalId}#debrief-h`,
      title: `How did ${d.title ?? 'that session'} feel?`,
      detail: 'Rate the effort so your coach can read it.',
      tone: 'ink',
      icon: 'feel',
    })
  }
  // Friends: incoming requests and shared-session invites.
  const fs = friendsSummary.value
  if (fs && (fs.incomingRequests > 0 || fs.pendingInvites > 0)) {
    out.push({
      key: 'friends',
      to: fs.incomingRequests > 0 ? '/friends?tab=friends' : '/friends?tab=together',
      title: [
        fs.incomingRequests > 0 && `${fs.incomingRequests} friend request${fs.incomingRequests === 1 ? '' : 's'}`,
        fs.pendingInvites > 0 && `${fs.pendingInvites} session invite${fs.pendingInvites === 1 ? '' : 's'}`,
      ]
        .filter(Boolean)
        .join(' · '),
      detail: 'Answer them on the Friends page.',
      tone: 'accent',
      icon: 'friends',
    })
  }
  if (incompleteSteps.value.length) {
    out.push({
      key: 'profile',
      to: `/onboarding/${incompleteSteps.value[0]}`,
      title: 'Finish your profile',
      detail: `Still to fill: ${incompleteSteps.value.map((s) => stepLabels[s]).join(', ')}`,
      tone: 'ink',
      icon: 'profile',
    })
  }
  if (coachNudge.value && mode.value === 'plan') {
    out.push({
      key: 'nudge',
      to: `/coach?prompt=${encodeURIComponent(coachNudge.value)}`,
      title: 'Ask your coach',
      detail: coachNudge.value,
      tone: 'accent',
      icon: 'coach',
    })
  }
  return out
})

const setupSteps = computed(() => [
  { label: 'Connect Garmin or intervals.icu', to: '/onboarding/connect', done: hasSource.value },
  { label: 'Add your goal race', to: '/races', done: (onboarding.value?.races.count ?? 0) > 0 },
  { label: 'Build your training plan', to: '/plan', done: false },
])

/* ── today: one-tap done ── */
function patchLog(session: ApiPlanSession, entry: ApiSessionLogEntry | null) {
  if (!plan.value) return
  const key = sessionLogKey(session.sessionKey, session.weekNumber)
  const next = { ...plan.value.logs }
  if (entry) next[key] = entry
  else delete next[key]
  plan.value = { ...plan.value, logs: next }
}
async function toggleDone(session: ApiPlanSession) {
  const log = logOf(session)
  if (log?.source === 'auto') return
  try {
    if (log?.status === 'completed') {
      await api(`/api/plan/sessions/${session.id}/log`, { method: 'DELETE' })
      patchLog(session, null)
    } else {
      const res = await api<{ log: ApiSessionLogEntry }>(`/api/plan/sessions/${session.id}/log`, {
        method: 'PUT',
        body: { status: 'completed', actualDurationMin: null, rpe: null, notes: null },
      })
      patchLog(session, res.log)
    }
    actionError.value = null
  } catch (e) {
    actionError.value = errorMessage(e, 'Could not update the session.')
  }
}
</script>

<template>
  <div class="mx-auto w-full md:max-w-[640px] lg:max-w-[1040px] pt-5 md:pt-8">
    <!-- Header -->
    <header class="flex items-start justify-between gap-3 px-1 mb-5">
      <div class="min-w-0">
        <div class="text-[12px] font-mono uppercase tracking-mono text-mute-2">{{ dateLabel }}</div>
        <h1 class="mt-1 font-display font-extrabold text-[28px] md:text-[34px] leading-[1.05] tracking-tight">
          {{ greeting }}, {{ firstName }}
        </h1>
        <NuxtLink
          v-if="nextRace"
          to="/races"
          class="mt-2 inline-flex max-w-full items-center gap-1.5 text-[13px] text-mute hover:text-ink transition focus-coral rounded"
        >
          <svg viewBox="0 0 24 24" class="w-3.5 h-3.5 shrink-0 text-accent" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 21V4M5 4h11l-2 4 2 4H5" /></svg>
          <span class="truncate">
            <template v-if="nextRace.daysOut === 0">Race day · {{ nextRace.raceName }}</template>
            <template v-else><span class="font-semibold text-ink tnum">{{ nextRace.daysOut }} days</span> to {{ nextRace.raceName }}</template>
          </span>
        </NuxtLink>
      </div>
      <NuxtLink to="/settings/profile" class="shrink-0 rounded-full focus-coral" aria-label="Profile and settings">
        <UiUserAvatar :size="40" />
      </NuxtLink>
    </header>

    <!-- Load / action errors -->
    <div
      v-if="failedSources.length > 0"
      role="alert"
      class="card-tight mb-4 px-4 py-3 border-danger/40 bg-danger-soft flex items-center justify-between gap-3"
    >
      <div class="text-[13px] text-danger min-w-0">Couldn't load {{ failedSources.join(', ') }}.</div>
      <button
        type="button"
        class="shrink-0 px-3.5 py-1.5 rounded-full text-[12px] font-medium bg-ink text-bg hover:bg-ink-2 transition disabled:opacity-50"
        :disabled="retrying"
        @click="retryLoad"
      >
        {{ retrying ? 'Retrying…' : 'Retry' }}
      </button>
    </div>
    <div
      v-if="actionError"
      role="alert"
      class="card-tight mb-4 px-4 py-3 border-danger/40 bg-danger-soft flex items-center justify-between gap-3"
    >
      <div class="text-[13px] text-danger">{{ actionError }}</div>
      <button
        type="button"
        aria-label="Dismiss error"
        class="shrink-0 w-7 h-7 rounded-full hover:bg-bg text-mute hover:text-ink flex items-center justify-center"
        @click="actionError = null"
      >
        <svg viewBox="0 0 24 24" class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M6 18 18 6" /></svg>
      </button>
    </div>

    <HomeWrappedCard />

    <div
      class="space-y-4"
      :class="coreLoaded && mode === 'setup' ? 'lg:max-w-[560px]' : 'lg:space-y-0 lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-5 lg:items-start'"
    >
      <!-- Left: today + what needs you -->
      <div class="space-y-4">
        <template v-if="!coreLoaded">
          <UiSkeleton class="h-[260px]" />
          <UiSkeleton class="h-[96px]" />
          <span class="sr-only" role="status">Loading</span>
        </template>
        <UiCard v-else-if="loadErrors.plan" class="text-center" padding="p-6">
          <UiMonoLabel class="mb-2">Plan unavailable</UiMonoLabel>
          <p class="text-[13.5px] text-mute">{{ loadErrors.plan }}</p>
        </UiCard>
        <HomeTodayCard
          v-else
          :mode="mode"
          :sessions="todaySessions"
          :logs="mergedLogs"
          :matches="plan?.reconciliation ?? {}"
          :week="currentWeek"
          :next-session="nextSession"
          :readiness="readiness"
          :readiness-state="rstate"
          :readiness-stale-days="readinessStaleDays"
          :setup-steps="setupSteps"
          @toggle="toggleDone"
        />

        <!-- Readiness adjustment (renders only when it proposes a change) -->
        <HomeReadinessCard v-if="coreLoaded && plan" @changed="reloadPlan" />

        <HomeInbox v-if="coreLoaded" :items="inbox" />
      </div>

      <!-- Right: glance stack (nothing to show before the first sync) -->
      <div v-if="!coreLoaded || mode !== 'setup'" class="space-y-4">
        <template v-if="extrasLoaded">
          <HomeWeekCard
            v-if="mode === 'plan' || weekActivities.length"
            :days="weekDays"
            :label="weekLabel"
            :to="mode === 'plan' && currentWeek ? `/plan?week=${currentWeek.weekNumber}` : '/calendar'"
            :done-min="weekDoneMin"
            :planned-min="weekPlannedMin"
            :sessions-done="mode === 'plan' ? weekSessions.filter((s) => logOf(s)?.status === 'completed').length : weekActivities.length"
            :sessions-planned="mode === 'plan' ? weekSessions.length : null"
          />
          <HomeLatestActivity v-if="latest" :activity="latest" :debrief="latestDebrief" />
          <HomeFitnessCard v-if="formSeries.length && latest" :series="formSeries" />
          <p v-if="!latest" class="card-tight p-5 text-[13.5px] text-mute">
            No activities yet. They show up here after your first sync.
          </p>
        </template>
        <template v-else>
          <UiSkeleton class="h-[168px]" />
          <UiSkeleton class="h-[150px]" />
          <UiSkeleton class="h-[132px]" />
        </template>
      </div>
    </div>
  </div>
</template>
