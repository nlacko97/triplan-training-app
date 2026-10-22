<script setup lang="ts">
/**
 * Dashboard — the morning command center. Answers "what do I do today, and am
 * I OK?" before it offers navigation. Composes surfaces that already exist in
 * the API/components:
 *   - Today hero (what to do right now, one-tap done/skip)
 *   - Readiness + directive band (computeReadiness + trainingStatus headline)
 *   - Form snapshot, race countdown + projected fitness, week-at-a-glance
 *   - One grounded coach nudge deep-linking into the coach
 * Falls back to the plan-generation CTA when there's no active plan.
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
  type ApiPlan,
  type ApiPlanSession,
  type ApiSessionLogEntry,
} from '~~/shared/schemas/plan'
import type { ApiWellness } from '~~/shared/types/activity'

definePageMeta({ middleware: 'auth' })

type AcwrZone = 'detraining' | 'optimal' | 'caution' | 'high_risk' | 'unknown'
type TrainingStatus = {
  rampPerWeek: number | null
  acwr: number | null
  acwrZone: AcwrZone
  monotony: number | null
  fitnessTrend: 'rising' | 'flat' | 'declining' | 'unknown'
  tsbNow: number | null
  headline: string
}
type RaceProgress = {
  raceId: number
  raceName: string
  raceDate: string
  priority: 'A' | 'B' | 'C'
  daysOut: number
  currentCtl: number | null
  projectedCtl: number | null
  fitnessTrend: 'rising' | 'flat' | 'declining' | 'unknown'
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
  formNow: { ctl: number | null; atl: number | null; tsb: number | null }
  trainingStatus: TrainingStatus
  /** Server-computed readiness (shared/readiness.ts) — preferred over the client fallback. */
  readinessNow?: ReadinessDetail | null
}

const user = useCurrentUser()
const state = useOnboardingState()
const api = useApi()
const plan = ref<ApiPlan | null>(null)
const progress = ref<Progress | null>(null)
const wellness = ref<ApiWellness[]>([])

function isoOffset(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return localIsoDate(d)
}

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

function loadDashboard() {
  return Promise.all([
    refreshOnboardingState(),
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
          query: { from: isoOffset(-READINESS_HISTORY_DAYS), to: isoOffset(0) },
        })
        wellness.value = r.entries.slice().sort((a, b) => (a.date < b.date ? -1 : 1))
      })
    }),
  ])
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
    await loadDashboard()
  } finally {
    retrying.value = false
  }
}

await loadDashboard()

const today = new Date()
const todayIso = localIsoDate(today)
const dateLabel = today.toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'short' })

const firstName = computed(() => user.value?.name?.split(' ')[0] ?? 'there')
const greeting = computed(() => {
  const h = today.getHours()
  if (h < 5) return 'Hello'
  if (h < 12) return 'Good morning'
  if (h < 18) return 'Good afternoon'
  return 'Good evening'
})

const incompleteSteps = computed(() => stepOrder.filter((s) => !isStepDone(state.value, s)))
const ftpWatts = computed(() => state.value?.metrics.data.ftpWatts ?? null)
const cssSeconds = computed(() => state.value?.metrics.data.cssSecondsPer100m ?? null)
const racesCount = computed(() => state.value?.races.count ?? 0)

function formatPace(s: number | null) {
  if (s === null) return '—'
  const m = Math.floor(s / 60)
  const sec = s % 60
  return `${m}:${sec.toString().padStart(2, '0')}`
}

/* ── readiness ── */
const readinessNow = computed(() => progress.value?.readinessNow ?? null)
const readiness = computed<number | null>(() => {
  if (readinessNow.value) return readinessNow.value.score
  // Fallback: compute from raw wellness (same shared model as the server).
  const l = wellness.value[wellness.value.length - 1]
  if (l?.readiness !== null && l?.readiness !== undefined) return l.readiness
  return computeReadiness(wellness.value)
})
const readinessStaleDays = computed(() =>
  readinessNow.value?.isStale ? Math.max(1, readinessNow.value.daysStale) : null,
)
const rstate = computed(() => readinessState(readiness.value))

/* ── form ── */
const formNow = computed(() => progress.value?.formNow ?? { ctl: null, atl: null, tsb: null })
const status = computed(() => progress.value?.trainingStatus ?? null)
const trendArrow = computed(() => {
  switch (status.value?.fitnessTrend) {
    case 'rising': return { glyph: '↗', tone: 'text-positive' }
    case 'declining': return { glyph: '↘', tone: 'text-warn' }
    case 'flat': return { glyph: '→', tone: 'text-mute' }
    default: return { glyph: '', tone: 'text-mute-2' }
  }
})

/* ── next race ── */
const nextRace = computed(() => (progress.value?.raceProgress ?? []).find((r) => r.daysOut >= 0) ?? null)

/* ── current-week glance ── */
const currentWeek = computed(() => (plan.value ? findCurrentPlanWeek(plan.value.weeks, todayIso) : null))
const currentAdherence = computed(() => {
  const wk = currentWeek.value?.weekNumber
  if (wk == null) return null
  return progress.value?.weeklyAdherence.find((a) => a.weekNumber === wk) ?? null
})
const weekDonePct = computed(() => {
  const a = currentAdherence.value
  if (!a || a.plannedHours <= 0) return 0
  return Math.min(100, Math.round((a.actualHours / a.plannedHours) * 100))
})

/* ── coach nudge — a single grounded insight, priority-ordered ── */
const coachNudge = computed<string | null>(() => {
  if (nextRace.value && nextRace.value.daysOut <= 14) {
    return `${nextRace.value.raceName} is ${nextRace.value.daysOut} day${nextRace.value.daysOut === 1 ? '' : 's'} out — want help dialing in the taper and race-day pacing?`
  }
  const z = status.value?.acwrZone
  if (z === 'high_risk') return 'Your acute load is spiking into the high-risk band. Ask me to reshuffle this week to protect recovery.'
  if (z === 'caution') return 'The ramp is getting aggressive. Want me to check whether this week is safe to push?'
  if (readiness.value !== null && readiness.value < 45) return 'Recovery markers are low. I can soften today’s session to keep adaptation on track.'
  if (currentAdherence.value?.status === 'missed') return 'Last week came in well under plan. Want me to rebalance the rest of the block?'
  // (The training-status headline already shows in the readiness band above, so it isn't repeated here.)
  if (plan.value && isPlanFinished(plan.value.weeks, todayIso)) {
    return 'Your plan has finished. Want help shaping the next block around your current fitness and races?'
  }
  return null
})

/* ── today-hero log wiring (manual) ── */
function patchLog(session: ApiPlanSession, entry: ApiSessionLogEntry | null) {
  if (!plan.value) return
  const key = sessionLogKey(session.sessionKey, session.weekNumber)
  const next = { ...plan.value.logs }
  if (entry) next[key] = entry
  else delete next[key]
  plan.value = { ...plan.value, logs: next }
}
async function quickMark(session: ApiPlanSession, statusVal: 'completed' | 'skipped') {
  try {
    const res = await api<{ log: ApiSessionLogEntry }>(`/api/plan/sessions/${session.id}/log`, {
      method: 'PUT',
      body: { status: statusVal, actualDurationMin: null, rpe: null, notes: null },
    })
    patchLog(session, res.log)
    actionError.value = null
  } catch (e) {
    actionError.value = errorMessage(e, 'Could not update the session.')
  }
}
async function clearLog(session: ApiPlanSession) {
  try {
    await api(`/api/plan/sessions/${session.id}/log`, { method: 'DELETE' })
    patchLog(session, null)
    actionError.value = null
  } catch (e) {
    actionError.value = errorMessage(e, 'Could not clear the session log.')
  }
}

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

function goToPlan(weekNumber?: number) {
  navigateTo(weekNumber ? `/plan?week=${weekNumber}` : '/plan')
}
</script>

<template>
  <!-- Page chrome label -->
  <div class="pt-3 pb-2 text-[11px] font-mono uppercase tracking-mono flex items-center justify-between text-mute-2">
    <span>TriPlan / Dashboard</span>
    <span class="flex items-center gap-1.5">
      <span class="w-1.5 h-1.5 rounded-full pulse bg-accent" />
      {{ dateLabel }}
    </span>
  </div>

  <header class="pt-3 pb-5 flex items-center justify-between">
    <div class="flex items-center gap-3">
      <div class="w-10 h-10 rounded-full grad-ink text-bg flex items-center justify-center font-display font-bold text-sm shadow-soft">
        {{ (user?.name?.[0] ?? '·').toUpperCase() }}
      </div>
      <div class="leading-tight">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2">{{ greeting }}</div>
        <div class="font-display font-extrabold text-[22px] leading-none tracking-tight">{{ firstName }}</div>
      </div>
    </div>
  </header>

  <!-- Load / action errors — surfaced with a retry instead of silently blank cards -->
  <div
    v-if="failedSources.length > 0"
    role="alert"
    class="card-tight mb-4 px-4 py-3 border-danger/40 bg-danger-soft flex items-start justify-between gap-3"
  >
    <div class="min-w-0">
      <div class="text-[13px] font-medium text-danger">Couldn't load {{ failedSources.join(', ') }}.</div>
      <div class="text-[11.5px] text-mute mt-0.5">Some cards below may be missing or out of date.</div>
    </div>
    <button
      type="button"
      class="shrink-0 px-3.5 py-1.5 rounded-full text-[11px] font-mono uppercase tracking-mono bg-ink text-bg hover:bg-ink-2 transition disabled:opacity-50"
      :disabled="retrying"
      @click="retryLoad"
    >
      {{ retrying ? 'Retrying…' : 'Retry' }}
    </button>
  </div>
  <div
    v-if="actionError"
    role="alert"
    class="card-tight mb-4 px-4 py-3 border-danger/40 bg-danger-soft flex items-start justify-between gap-3"
  >
    <div class="text-[13px] text-danger">{{ actionError }}</div>
    <button
      type="button"
      aria-label="Dismiss error"
      class="shrink-0 w-7 h-7 rounded-full hover:bg-bg text-mute hover:text-ink flex items-center justify-center"
      @click="actionError = null"
    >
      <svg viewBox="0 0 24 24" class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
        <path d="M6 6l12 12M6 18 18 6" />
      </svg>
    </button>
  </div>

  <!-- Profile completion banner -->
  <UiCard v-if="incompleteSteps.length > 0" tight class="mb-4 bg-accent-soft border-accent/40">
    <UiMonoLabel tone="accent" class="mb-2">Finish your profile</UiMonoLabel>
    <div class="text-[13.5px] mb-3 leading-relaxed">
      {{ incompleteSteps.length }} step{{ incompleteSteps.length === 1 ? '' : 's' }}
      still to fill — a richer profile means a sharper plan when you generate one.
    </div>
    <div class="flex flex-wrap gap-2">
      <NuxtLink
        v-for="s in incompleteSteps"
        :key="s"
        :to="`/onboarding/${s}`"
        class="px-3 py-1.5 rounded-full text-[11px] font-mono uppercase tracking-mono bg-ink text-bg hover:bg-accent transition"
      >
        {{ stepLabels[s] }} →
      </NuxtLink>
    </div>
  </UiCard>

  <!-- ───────────── ACTIVE PLAN: command center ───────────── -->
  <div v-if="plan" class="stagger space-y-4">
    <!-- Readiness-adaptive morning card (hides itself when there's nothing to say) -->
    <HomeReadinessCard @changed="reloadPlan" />

    <!-- Post-session debriefs + "how did it feel?" (renders nothing when there are none) -->
    <HomeDebriefCard />

    <!-- Detected threshold changes (renders nothing when there are none) -->
    <ThresholdsThresholdNudge />

    <!-- Today hero -->
    <UiCard class="card-raised" padding="p-5 md:p-7">
      <PlanTodayHero
        :all-sessions="plan.sessions"
        :logs="mergedLogs"
        :weeks="plan.weeks"
        :races="plan.races"
        @quick-mark="quickMark"
        @clear-log="clearLog"
        @open-log="(s) => goToPlan(s.weekNumber)"
        @jump-next="(wk) => goToPlan(wk)"
      />
    </UiCard>

    <!-- Readiness + directive band -->
    <NuxtLink to="/health" class="block">
      <div class="relative overflow-hidden rounded-card grad-ink text-bg p-5 md:p-6 shadow-hero group">
        <div class="grain-overlay absolute inset-0 opacity-60" />
        <div class="relative flex items-center gap-5">
          <div class="text-center shrink-0">
            <div class="font-display-x font-extrabold text-[52px] md:text-[60px] leading-none tnum" :style="{ color: rstate.onDark }">
              {{ readiness ?? '—' }}
            </div>
            <div class="text-[11px] font-mono uppercase tracking-mono text-bg/50 mt-1">Readiness</div>
            <span
              v-if="readinessStaleDays !== null"
              class="inline-block mt-1.5 px-1.5 py-0.5 rounded-full bg-warn/25 text-[11px] font-mono uppercase tracking-mono text-bg/85"
              :title="readinessNow?.asOfDate ? `Latest wellness: ${readinessNow.asOfDate}` : undefined"
            >
              Stale · {{ readinessStaleDays }}d
            </span>
          </div>
          <div class="w-px self-stretch bg-white/10" />
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2 mb-1.5">
              <span class="w-1.5 h-1.5 rounded-full pulse" :style="{ background: rstate.onDark }" />
              <span class="text-[11px] font-mono uppercase tracking-mono font-semibold">{{ rstate.label }}</span>
            </div>
            <p class="text-[13.5px] md:text-[15px] leading-snug text-bg/90 font-medium">{{ rstate.advice }}</p>
            <p v-if="status?.headline" class="text-[12.5px] leading-snug text-bg/70 mt-1.5">{{ status.headline }}</p>
          </div>
          <svg viewBox="0 0 24 24" class="w-5 h-5 text-bg/40 group-hover:text-bg/80 transition shrink-0 self-start" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
            <path d="m9 18 6-6-6-6" />
          </svg>
        </div>
      </div>
    </NuxtLink>

    <!-- Glance cards -->
    <!-- auto-fit: one or two cards fill the row instead of leaving empty columns -->
    <div class="grid grid-cols-[repeat(auto-fit,minmax(min(100%,260px),1fr))] gap-3">
      <!-- Form snapshot -->
      <NuxtLink v-if="formNow.tsb !== null" to="/stats" class="card-interactive focus-coral p-5 block">
        <div class="flex items-center justify-between mb-3">
          <UiMonoLabel>Form</UiMonoLabel>
          <span class="text-[12px] font-mono font-semibold" :class="trendArrow.tone">{{ trendArrow.glyph }}</span>
        </div>
        <div class="font-display font-extrabold text-[40px] leading-none tnum" :class="(formNow.tsb ?? 0) >= 0 ? 'text-positive' : 'text-warn'">
          {{ formNow.tsb! > 0 ? '+' : '' }}{{ formNow.tsb!.toFixed(1) }}
        </div>
        <div class="flex items-center gap-3 mt-3 text-[11px] font-mono text-mute tnum">
          <span>CTL {{ formNow.ctl?.toFixed(0) ?? '—' }}</span>
          <span class="text-line">·</span>
          <span>ATL {{ formNow.atl?.toFixed(0) ?? '—' }}</span>
        </div>
      </NuxtLink>

      <!-- Race countdown -->
      <NuxtLink v-if="nextRace" to="/stats" class="card-interactive focus-coral p-5 block">
        <div class="flex items-center justify-between mb-3">
          <UiMonoLabel>{{ nextRace.priority }} race</UiMonoLabel>
          <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2 truncate max-w-[110px]">{{ nextRace.raceName }}</span>
        </div>
        <div class="flex items-baseline gap-1.5">
          <span class="font-display font-extrabold text-[40px] leading-none tnum text-accent">{{ nextRace.daysOut }}</span>
          <span class="text-[12px] font-mono text-mute-2">days out</span>
        </div>
        <div v-if="nextRace.projectedCtl !== null" class="flex items-center gap-2 mt-3 text-[11px] font-mono text-mute tnum">
          <span>Fitness {{ nextRace.currentCtl?.toFixed(0) ?? '—' }}</span>
          <span class="text-accent">→ {{ nextRace.projectedCtl.toFixed(0) }}</span>
          <span class="text-mute-2">projected</span>
        </div>
      </NuxtLink>

      <!-- Week at a glance -->
      <NuxtLink v-if="currentAdherence && currentWeek" :to="`/plan?week=${currentWeek.weekNumber}`" class="card-interactive focus-coral p-5 block">
        <div class="flex items-center justify-between mb-3">
          <UiMonoLabel>This week</UiMonoLabel>
          <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">Wk {{ currentWeek.weekNumber }}</span>
        </div>
        <div class="flex items-baseline gap-1.5">
          <span class="font-display font-extrabold text-[40px] leading-none tnum">{{ weekDonePct }}</span>
          <span class="text-[12px] font-mono text-mute-2">% done</span>
        </div>
        <div class="mt-3 h-1.5 rounded-full bg-line overflow-hidden">
          <div class="h-full rounded-full bg-ink transition-all" :style="{ width: `${weekDonePct}%` }" />
        </div>
        <div class="mt-2 text-[11px] font-mono text-mute tnum">
          {{ currentAdherence.actualHours }}h of {{ currentAdherence.plannedHours }}h planned
        </div>
      </NuxtLink>
    </div>

    <!-- Coach nudge -->
    <NuxtLink v-if="coachNudge" to="/coach" class="block">
      <UiCard tight class="bg-accent-soft border-accent/40 hover:border-accent transition group">
        <div class="flex items-start gap-3">
          <div class="w-8 h-8 rounded-xl bg-accent text-white flex items-center justify-center shrink-0 shadow-pop">
            <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M4 5h16v10H7l-3 4z" />
            </svg>
          </div>
          <div class="min-w-0 flex-1">
            <UiMonoLabel tone="accent" class="mb-1">Coach nudge</UiMonoLabel>
            <p class="text-[13.5px] leading-snug text-ink-2">{{ coachNudge }}</p>
          </div>
          <span class="text-[11px] font-mono uppercase tracking-mono text-accent shrink-0 self-center group-hover:translate-x-0.5 transition-transform">Ask →</span>
        </div>
      </UiCard>
    </NuxtLink>
  </div>

  <!-- Plan failed to load: don't pretend there's no plan -->
  <UiCard v-else-if="loadErrors.plan" class="text-center" padding="p-6 md:p-8">
    <UiMonoLabel class="mb-2">Plan unavailable</UiMonoLabel>
    <p class="text-[13.5px] text-mute max-w-md mx-auto">{{ loadErrors.plan }}</p>
    <button
      type="button"
      class="mt-4 px-5 py-2.5 rounded-card-tight font-medium text-sm bg-ink text-bg hover:bg-accent transition disabled:opacity-50"
      :disabled="retrying"
      @click="retryLoad"
    >
      {{ retrying ? 'Retrying…' : 'Try again' }}
    </button>
  </UiCard>

  <!-- ───────────── NO PLAN: generation CTA ───────────── -->
  <div v-else class="stagger space-y-4">
    <HomeDebriefCard />
    <UiCard class="card-raised" padding="p-6 md:p-8">
      <div class="flex items-center justify-between mb-5">
        <UiChipLabel tone="accent" dot>Coming up</UiChipLabel>
        <UiMonoLabel>plan ready</UiMonoLabel>
      </div>
      <div class="font-display-x font-extrabold text-[40px] md:text-[52px] leading-[0.92] tracking-tight">
        Build your<br />training plan.
      </div>
      <p class="mt-4 text-[13.5px] leading-relaxed text-mute max-w-md">
        Generate a periodised, race-aware plan from your profile, metrics, and goal races.
        AI-built, regenerable, yours to adjust as the season unfolds.
      </p>
      <div class="mt-6 flex items-center gap-3">
        <NuxtLink to="/plan" class="px-5 py-3 rounded-card-tight font-medium text-sm bg-ink text-bg hover:bg-accent transition shadow-soft">
          Generate plan
        </NuxtLink>
        <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">Takes ~30–60s</span>
      </div>
    </UiCard>

    <section class="grid grid-cols-2 gap-3">
      <UiStatTile label="FTP" :value="ftpWatts ?? '—'" :unit="ftpWatts ? 'W' : undefined" />
      <UiStatTile label="Swim CSS" :value="cssSeconds ? formatPace(cssSeconds) : '—'" unit="/100m" />
      <UiStatTile label="Races" :value="racesCount" />
      <UiStatTile label="Plan" value="—" />
    </section>

    <section>
      <UiMonoLabel class="mb-3">Explore</UiMonoLabel>
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <NuxtLink to="/calendar" class="card-interactive focus-coral p-4 group">
          <UiMonoLabel class="mb-3">Calendar</UiMonoLabel>
          <div class="font-display font-bold text-[18px] leading-tight tracking-tight">Every session<br />on one grid.</div>
          <div class="mt-3 text-[11px] font-mono uppercase tracking-mono text-mute group-hover:text-accent transition">Open →</div>
        </NuxtLink>
        <NuxtLink to="/stats" class="card-interactive focus-coral p-4 group">
          <UiMonoLabel class="mb-3">Stats</UiMonoLabel>
          <div class="font-display font-bold text-[18px] leading-tight tracking-tight">Training load,<br />form, sport split.</div>
          <div class="mt-3 text-[11px] font-mono uppercase tracking-mono text-mute group-hover:text-accent transition">Open →</div>
        </NuxtLink>
        <NuxtLink to="/health" class="card-interactive focus-coral p-4 group">
          <UiMonoLabel class="mb-3">Health</UiMonoLabel>
          <div class="font-display font-bold text-[18px] leading-tight tracking-tight">HRV, sleep,<br />how you feel.</div>
          <div class="mt-3 text-[11px] font-mono uppercase tracking-mono text-mute group-hover:text-accent transition">Open →</div>
        </NuxtLink>
      </div>
    </section>
  </div>
</template>
