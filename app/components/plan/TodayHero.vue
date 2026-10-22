<script setup lang="ts">
import {
  sessionLogKey,
  PHASE_LABELS,
  type ApiPlanSession,
  type ApiPlanWeek,
  type ApiPlanRace,
  type ApiSessionLogEntry,
} from '~~/shared/schemas/plan'
import { addDaysIso } from '~~/shared/planRules'

/**
 * "What do I do right now" — the dominant top-of-page surface.
 *
 * Magazine-style composition: a clean eyebrow row with date + plan context, a
 * confident headline (either the day's first workout title or a multi-session
 * summary), and below it each session as a divider-separated row rather than a
 * nested card. Race countdown lives inline in the eyebrow so it doesn't fight
 * the headline for attention.
 */
const props = defineProps<{
  allSessions: ApiPlanSession[]
  logs: Record<string, ApiSessionLogEntry>
  weeks: ApiPlanWeek[]
  races: ApiPlanRace[]
}>()

const emit = defineEmits<{
  'quick-mark': [session: ApiPlanSession, status: 'completed' | 'skipped']
  'clear-log': [session: ApiPlanSession]
  'open-log': [session: ApiPlanSession]
  'jump-next': [weekNumber: number, dayOfWeek: number]
}>()

const today = computed(() => new Date())
const todayIso = computed(() => localIsoDate(today.value))

const todaySessions = computed(() =>
  props.allSessions
    .filter((s) => s.scheduledDate === todayIso.value && s.type !== 'rest')
    .sort((a, b) => a.sessionKey.localeCompare(b.sessionKey)),
)

const todayWeek = computed(() => findCurrentPlanWeek(props.weeks, todayIso.value))
const planFinished = computed(() => isPlanFinished(props.weeks, todayIso.value))
const planEndLabel = computed(() => {
  const last = props.weeks[props.weeks.length - 1]
  if (!last) return ''
  const end = new Date(`${addDaysIso(last.weekStartDate, 6)}T00:00:00Z`)
  return end.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
})

const nextSession = computed(() => {
  return (
    props.allSessions
      .filter((s) => s.type !== 'rest')
      .filter((s) => s.scheduledDate > todayIso.value)
      .filter((s) => {
        const log = props.logs[sessionLogKey(s.sessionKey, s.weekNumber)]
        return !log || log.status !== 'completed'
      })
      .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))[0] ?? null
  )
})

const nextSessionRelative = computed(() => {
  if (!nextSession.value) return ''
  const a = new Date(`${todayIso.value}T00:00:00Z`).getTime()
  const b = new Date(`${nextSession.value.scheduledDate}T00:00:00Z`).getTime()
  const days = Math.round((b - a) / 86_400_000)
  if (days === 1) return 'Tomorrow'
  if (days < 7) return new Date(b).toLocaleDateString('en-US', { weekday: 'long' })
  return new Date(b).toLocaleDateString('en-US', { day: 'numeric', month: 'short' })
})

const shortDate = computed(() =>
  today.value.toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'short' }),
)

const nextRace = computed(() => {
  return (
    props.races
      .filter((r) => r.raceDate >= todayIso.value)
      .sort((a, b) => a.raceDate.localeCompare(b.raceDate))[0] ?? null
  )
})

const daysToRace = computed(() => {
  if (!nextRace.value) return null
  const a = new Date(`${todayIso.value}T00:00:00Z`).getTime()
  const b = new Date(`${nextRace.value.raceDate}T00:00:00Z`).getTime()
  return Math.max(0, Math.round((b - a) / 86_400_000))
})

function logFor(s: ApiPlanSession): ApiSessionLogEntry | null {
  return props.logs[sessionLogKey(s.sessionKey, s.weekNumber)] ?? null
}

function onQuick(s: ApiPlanSession, status: 'completed' | 'skipped') {
  const log = logFor(s)
  if (log?.status === status) emit('clear-log', s)
  else emit('quick-mark', s, status)
}

function fmtMin(min: number): string {
  if (min >= 60) {
    const h = Math.floor(min / 60)
    const m = min % 60
    return m === 0 ? `${h}h` : `${h}h ${m}m`
  }
  return `${min} min`
}

const totalTodayMin = computed(() =>
  todaySessions.value.reduce((sum, s) => sum + (s.durationMin ?? 0), 0),
)

const headline = computed(() => {
  const n = todaySessions.value.length
  if (n === 0) return planFinished.value ? 'Plan complete' : 'Recovery day'
  if (n === 1) return todaySessions.value[0]!.title
  if (n === 2) return 'Double session'
  return `${n} sessions today`
})

function quickTargets(s: ApiPlanSession): { label: string; value: string }[] {
  const t = s.target ?? {}
  const out: { label: string; value: string }[] = []
  if (t.zone) out.push({ label: 'zone', value: t.zone })
  if (typeof t.rpe === 'number') out.push({ label: 'rpe', value: String(t.rpe) })
  if (t.pacePerKm) out.push({ label: 'pace', value: t.pacePerKm })
  if (t.power) out.push({ label: 'power', value: t.power })
  if (t.heartRate) out.push({ label: 'hr', value: t.heartRate })
  return out
}

function sessionSlot(idx: number): string {
  if (todaySessions.value.length === 1) return ''
  if (idx === 0) return 'AM'
  if (idx === 1) return 'PM'
  return `S${idx + 1}`
}
</script>

<template>
  <section class="relative">
    <!-- Eyebrow row -->
    <div class="flex items-center justify-between gap-3 mb-3 flex-wrap text-[11px] font-mono uppercase tracking-mono">
      <div class="flex items-center gap-2 text-mute-2">
        <span class="w-1.5 h-1.5 rounded-full bg-accent" aria-hidden="true" />
        <span class="text-ink-2 font-semibold">Today</span>
        <span class="text-mute-2">·</span>
        <span>{{ shortDate }}</span>
        <span v-if="todayWeek" class="text-mute-2">·</span>
        <span v-if="todayWeek" class="text-mute">
          Wk {{ todayWeek.weekNumber }} · {{ PHASE_LABELS[todayWeek.phase] }}
        </span>
      </div>
      <div
        v-if="nextRace && daysToRace !== null"
        class="flex items-center gap-2"
      >
        <span class="text-mute-2">{{ nextRace.priority }} race</span>
        <span class="font-display font-extrabold text-[14px] tracking-tight leading-none text-accent normal-case">
          {{ daysToRace === 0 ? 'TODAY' : `${daysToRace}d` }}
        </span>
        <span class="text-mute truncate max-w-[140px] normal-case font-sans text-[11px] tracking-normal">
          {{ nextRace.name }}
        </span>
      </div>
    </div>

    <!-- Headline -->
    <div class="flex items-start justify-between gap-4 mb-1">
      <h2 class="font-display font-extrabold text-[30px] md:text-[44px] leading-[0.95] tracking-tight">
        {{ headline }}
      </h2>
      <div
        v-if="todaySessions.length > 0"
        class="text-right shrink-0 leading-tight pt-1"
      >
        <div class="font-display font-extrabold text-[24px] md:text-[30px] tabular-nums leading-none">
          {{ fmtMin(totalTodayMin) }}
        </div>
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mt-1">
          Total
        </div>
      </div>
    </div>
    <p
      v-if="todayWeek?.focus"
      class="text-[12.5px] text-mute leading-snug mb-5"
    >
      <span class="text-mute-2 font-mono uppercase text-[11px] tracking-mono mr-1.5">Focus</span>
      {{ todayWeek.focus }}
    </p>
    <div v-else class="mb-5" />

    <!-- Sessions -->
    <div v-if="todaySessions.length > 0" class="space-y-5">
      <article
        v-for="(s, i) in todaySessions"
        :key="s.id"
        class="relative pt-5 first:pt-0"
        :class="i > 0 ? 'border-t border-line/70' : ''"
      >
        <!-- Per-session header line: sport / slot / title / duration -->
        <div class="flex items-baseline gap-3 mb-2 flex-wrap">
          <span
            class="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-mono font-extrabold"
            :style="{ color: sportColor(s.type) }"
          >
            <span
              class="w-1.5 h-1.5 rounded-full"
              :style="{ background: sportColor(s.type) }"
            />
            {{ s.type }}
            <span
              v-if="sessionSlot(i)"
              class="text-mute-2 ml-1"
            >· {{ sessionSlot(i) }}</span>
          </span>
          <h3 class="font-display font-bold text-[18px] md:text-[20px] leading-tight tracking-tight min-w-0 flex-1 truncate">
            {{ todaySessions.length === 1 ? '' : s.title }}
          </h3>
          <span
            v-if="s.durationMin"
            class="text-[12px] font-mono tabular-nums font-semibold text-ink-2 ml-auto shrink-0"
          >{{ fmtMin(s.durationMin) }}</span>
          <UiChipLabel
            v-if="logFor(s)?.status === 'completed'"
            tone="positive"
            dot
            class="!text-[11px] !py-0.5 !px-1.5"
          >
            Done
            <span v-if="logFor(s)?.rpe" class="ml-1 font-bold">RPE {{ logFor(s)?.rpe }}</span>
          </UiChipLabel>
          <UiChipLabel
            v-else-if="logFor(s)?.status === 'skipped'"
            tone="warn"
            class="!text-[11px] !py-0.5 !px-1.5"
          >
            Skipped
          </UiChipLabel>
        </div>

        <p
          v-if="s.description"
          class="text-[12.5px] text-mute leading-relaxed whitespace-pre-line mb-3"
        >
          {{ s.description }}
        </p>

        <!-- Headline targets — compact -->
        <div v-if="quickTargets(s).length" class="flex flex-wrap gap-1.5 mb-3">
          <span
            v-for="t in quickTargets(s)"
            :key="t.label"
            class="text-[11px] font-mono leading-none px-2 py-1 rounded-full bg-bg border border-line/80"
          >
            <span class="text-mute-2 uppercase mr-1 tracking-mono">{{ t.label }}</span>
            <span class="text-ink font-semibold">{{ t.value }}</span>
          </span>
        </div>

        <!-- Structured workout (compact in hero — full detail lives on the day card below) -->
        <div class="mb-4">
          <PlanStructuredWorkout
            variant="compact"
            :session-type="s.type"
            :duration-min="s.durationMin"
            :target="s.target"
          />
        </div>

        <!-- Action row -->
        <div class="flex items-center gap-2">
          <button
            type="button"
            class="px-4 py-2 rounded-card-tight text-[11px] font-mono uppercase tracking-mono font-semibold border transition flex items-center gap-1.5"
            :class="logFor(s)?.status === 'completed' ? 'bg-positive text-bg border-positive' : 'bg-card border-ink text-ink hover:bg-ink hover:text-bg'"
            @click="onQuick(s, 'completed')"
          >
            <span>✓</span> Done
          </button>
          <button
            type="button"
            class="px-3 py-2 rounded-card-tight text-[11px] font-mono uppercase tracking-mono border transition"
            :class="logFor(s)?.status === 'skipped' ? 'bg-warn text-bg border-warn' : 'bg-card border-line text-mute hover:border-warn hover:text-warn'"
            @click="onQuick(s, 'skipped')"
          >
            Skip
          </button>
          <button
            type="button"
            class="px-3 py-2 rounded-card-tight text-[11px] font-mono uppercase tracking-mono border border-line text-mute hover:text-ink hover:border-ink transition ml-auto"
            @click="emit('open-log', s)"
          >
            Log details →
          </button>
        </div>
      </article>
    </div>

    <!-- Plan over: nothing here is scheduled any more -->
    <div v-else-if="planFinished" class="space-y-4">
      <p class="text-[15px] text-ink-2 leading-relaxed max-w-xl">
        This plan finished on {{ planEndLabel }}. Today's training isn't planned yet, so build
        the next block to get sessions, targets and coaching back on track.
      </p>
      <NuxtLink
        to="/plan"
        class="inline-flex items-center gap-2 rounded-full bg-ink text-bg px-5 py-2.5 text-[14px] font-semibold hover:opacity-90 transition focus-coral"
      >
        Plan the next block
        <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
      </NuxtLink>
    </div>

    <!-- Rest day -->
    <div v-else class="space-y-4">
      <p class="text-[14px] text-ink-2 leading-relaxed max-w-xl">
        No sessions scheduled today. Sleep, eat well, move easy — adaptations
        happen on rest days. Lock the discipline of not training when the plan
        says not to.
      </p>
      <button
        v-if="nextSession"
        type="button"
        class="inline-flex items-center gap-3 bg-bg border border-line rounded-card-tight px-4 py-3 text-left hover:border-ink transition group"
        @click="emit('jump-next', nextSession.weekNumber, nextSession.dayOfWeek)"
      >
        <span
          class="w-1 self-stretch rounded-full"
          :style="{ background: sportColor(nextSession.type) }"
        />
        <div class="min-w-0">
          <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mb-0.5">
            Next · {{ nextSessionRelative }}
          </div>
          <div class="font-display font-bold text-[14px] leading-tight truncate">
            {{ nextSession.title }}
          </div>
        </div>
        <span class="font-mono text-[12px] font-semibold text-ink-2 tabular-nums ml-3 shrink-0">
          {{ nextSession.durationMin ? fmtMin(nextSession.durationMin) : '—' }}
        </span>
        <svg viewBox="0 0 24 24" class="w-4 h-4 text-mute group-hover:text-ink transition shrink-0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
          <path d="m9 18 6-6-6-6" />
        </svg>
      </button>
    </div>
  </section>
</template>
