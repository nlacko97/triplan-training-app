<script setup lang="ts">
import {
  sessionLogKey,
  PHASE_LABELS,
  type ApiPlanSession,
  type ApiPlanWeek,
  type ApiSessionLogEntry,
  type ApiSessionMatch,
} from '~~/shared/schemas/plan'
import type { ReadinessState } from '~/composables/useReadiness'
import { sportColor, sportIcon, sportLabel, sportTint } from '~/utils/sport'
import { fmtMinutes } from './format'

/**
 * Home hero: what today asks for. Readiness sits in the corner as one pill
 * (tap → Health); below it each of today's sessions is a single row with a
 * check button, or a rest-day / no-plan / set-up state. Everything else about
 * the session (structure, targets, logging) lives on the Plan page.
 */
type SetupStep = { label: string; to: string; done: boolean }

const props = defineProps<{
  mode: 'plan' | 'finished' | 'none' | 'setup'
  sessions: ApiPlanSession[]
  logs: Record<string, ApiSessionLogEntry>
  matches: Record<string, ApiSessionMatch>
  week: ApiPlanWeek | null
  nextSession: ApiPlanSession | null
  readiness: number | null
  readinessState: ReadinessState
  readinessStaleDays: number | null
  setupSteps: SetupStep[]
}>()

const emit = defineEmits<{ toggle: [session: ApiPlanSession] }>()

const totalMin = computed(() => props.sessions.reduce((n, s) => n + (s.durationMin ?? 0), 0))

const headline = computed(() => {
  if (props.mode === 'setup') return 'Let’s get you set up'
  if (props.mode === 'none') return 'No plan yet'
  if (props.mode === 'finished') return 'Plan complete'
  const n = props.sessions.length
  if (n === 0) return 'Rest day'
  if (n === 1) return props.sessions[0]!.title
  return `${n} sessions · ${fmtMinutes(totalMin.value)}`
})

const subline = computed(() => {
  if (props.mode === 'setup') return 'A few minutes now and your coach has something to work with.'
  if (props.mode === 'none') return 'Build a plan around your races and the hours you have.'
  if (props.mode === 'finished') return 'This block is done. Plan the next one to get sessions back.'
  if (props.readiness !== null) return props.readinessState.advice
  if (props.sessions.length === 0) return 'Sleep, eat well, move easy. This is where the training lands.'
  return null
})

function logFor(s: ApiPlanSession): ApiSessionLogEntry | null {
  return props.logs[sessionLogKey(s.sessionKey, s.weekNumber)] ?? null
}
function matchFor(s: ApiPlanSession): ApiSessionMatch | null {
  const m = props.matches[sessionLogKey(s.sessionKey, s.weekNumber)]
  return m && (m.status === 'matched_auto' || m.status === 'manual_locked') && m.primary ? m : null
}
function rowLink(s: ApiPlanSession): string {
  const m = matchFor(s)
  return m ? `/activities/${m.primary!.externalId}` : `/plan?week=${s.weekNumber}`
}
function keyTarget(s: ApiPlanSession): string | null {
  const t = s.target ?? {}
  return t.power ?? t.pacePerKm ?? t.heartRate ?? (t.zone ? `Z${String(t.zone).replace(/^z/i, '')}` : null)
}
function slot(i: number): string | null {
  if (props.sessions.length < 2) return null
  return i === 0 ? 'AM' : i === 1 ? 'PM' : `#${i + 1}`
}

const nextLabel = computed(() => {
  const n = props.nextSession
  if (!n) return ''
  const a = new Date(`${localTodayIso()}T00:00:00Z`).getTime()
  const b = new Date(`${n.scheduledDate}T00:00:00Z`).getTime()
  const days = Math.round((b - a) / 86_400_000)
  if (days === 1) return 'Tomorrow'
  if (days < 7) return new Date(b).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })
  return new Date(b).toLocaleDateString('en-US', { day: 'numeric', month: 'short', timeZone: 'UTC' })
})
</script>

<template>
  <section class="card-raised p-5 md:p-6" aria-labelledby="today-h">
    <!-- Eyebrow + readiness pill -->
    <div class="flex items-center justify-between gap-3">
      <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 truncate">
        <span class="text-ink-2 font-semibold">Today</span>
        <template v-if="week && mode === 'plan'"> · Wk {{ week.weekNumber }} · {{ PHASE_LABELS[week.phase] }}</template>
      </div>
      <NuxtLink
        v-if="readiness !== null"
        to="/health"
        class="shrink-0 inline-flex items-center gap-1.5 rounded-full border border-line bg-bg pl-2 pr-2.5 py-1 text-[12px] hover:border-ink transition focus-coral"
        :title="readinessStaleDays ? `Wellness is ${readinessStaleDays} day${readinessStaleDays === 1 ? '' : 's'} old` : 'Readiness'"
      >
        <span class="w-2 h-2 rounded-full" :style="{ background: readinessState.color }" aria-hidden="true" />
        <span class="font-display font-extrabold tnum">{{ readiness }}</span>
        <span class="text-mute">{{ readinessState.label }}</span>
        <span v-if="readinessStaleDays" class="text-warn font-mono text-[11px]">{{ readinessStaleDays }}d old</span>
      </NuxtLink>
    </div>

    <h2 id="today-h" class="mt-2 font-display font-extrabold text-[26px] md:text-[30px] leading-[1.05] tracking-tight line-clamp-2">
      {{ headline }}
    </h2>
    <p v-if="subline" class="mt-1.5 text-[13.5px] leading-snug text-mute">{{ subline }}</p>

    <!-- Sessions -->
    <ul v-if="mode === 'plan' && sessions.length" class="mt-4 -mx-1 divide-y divide-line/70">
      <li v-for="(s, i) in sessions" :key="s.id" class="flex items-center gap-3 px-1 py-3 first:pt-1 last:pb-0">
        <NuxtLink :to="rowLink(s)" class="flex items-center gap-3 min-w-0 flex-1 group focus-coral rounded-card-tight">
          <span
            class="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0"
            :style="{ background: sportTint(s.type, 0.14), color: sportColor(s.type) }"
            aria-hidden="true"
          >
            <svg viewBox="0 0 24 24" class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path :d="sportIcon(s.type)" />
            </svg>
          </span>
          <span class="min-w-0 flex-1">
            <span
              class="font-display font-bold text-[15.5px] leading-tight group-hover:text-accent transition"
              :class="[sessions.length === 1 ? 'block truncate' : 'line-clamp-2', logFor(s)?.status === 'skipped' ? 'line-through text-mute' : '']"
            >
              {{ sessions.length === 1 ? sportLabel(s.type) : s.title }}
            </span>
            <span class="mt-0.5 flex items-center gap-1.5 text-[12px] font-mono text-mute tnum truncate">
              <span v-if="slot(i)">{{ slot(i) }} ·</span>
              <span>{{ s.durationMin ? fmtMinutes(s.durationMin) : sportLabel(s.type) }}</span>
              <template v-if="matchFor(s)">
                <span aria-hidden="true">·</span><span class="text-positive">Synced</span>
              </template>
              <template v-else-if="keyTarget(s)">
                <span aria-hidden="true">·</span><span class="truncate">{{ keyTarget(s) }}</span>
              </template>
            </span>
          </span>
        </NuxtLink>
        <button
          type="button"
          class="w-10 h-10 shrink-0 rounded-full border-2 flex items-center justify-center transition focus-coral disabled:cursor-default"
          :class="logFor(s)?.status === 'completed'
            ? 'bg-positive border-positive text-bg'
            : logFor(s)?.status === 'skipped'
              ? 'border-warn text-warn'
              : 'border-line text-mute-2 hover:border-positive hover:text-positive'"
          :disabled="logFor(s)?.source === 'auto'"
          :aria-pressed="logFor(s)?.status === 'completed'"
          :aria-label="logFor(s)?.status === 'completed' ? `${s.title}: done` : `Mark ${s.title} done`"
          :title="logFor(s)?.source === 'auto' ? 'Matched to a synced activity' : logFor(s)?.status === 'skipped' ? 'Skipped' : undefined"
          @click="emit('toggle', s)"
        >
          <svg v-if="logFor(s)?.status !== 'skipped'" viewBox="0 0 24 24" class="w-[18px] h-[18px]" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="m5 12.5 4.5 4.5L19 7.5" />
          </svg>
          <svg v-else viewBox="0 0 24 24" class="w-[18px] h-[18px]" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true">
            <path d="M6 12h12" />
          </svg>
        </button>
      </li>
    </ul>

    <!-- Rest day: what's next -->
    <NuxtLink
      v-else-if="mode === 'plan' && nextSession"
      :to="`/plan?week=${nextSession.weekNumber}`"
      class="mt-4 flex items-center gap-3 rounded-card-tight bg-bg border border-line px-3.5 py-3 hover:border-ink transition focus-coral"
    >
      <span class="w-1 self-stretch rounded-full" :style="{ background: sportColor(nextSession.type) }" aria-hidden="true" />
      <span class="min-w-0 flex-1">
        <span class="block text-[11px] font-mono uppercase tracking-mono text-mute-2">Next · {{ nextLabel }}</span>
        <span class="block font-display font-bold text-[14.5px] leading-tight truncate">{{ nextSession.title }}</span>
      </span>
      <span v-if="nextSession.durationMin" class="text-[12px] font-mono text-ink-2 tnum shrink-0">{{ fmtMinutes(nextSession.durationMin) }}</span>
      <svg viewBox="0 0 24 24" class="w-4 h-4 text-mute-2 shrink-0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
    </NuxtLink>

    <!-- Set-up checklist (new athlete) -->
    <ol v-else-if="mode === 'setup'" class="mt-4 space-y-2">
      <li v-for="(step, i) in setupSteps" :key="step.label">
        <NuxtLink
          :to="step.to"
          class="flex items-center gap-3 rounded-card-tight border border-line px-3.5 py-3 transition focus-coral"
          :class="step.done ? 'bg-bg' : 'bg-card hover:border-ink'"
        >
          <span
            class="w-7 h-7 rounded-full flex items-center justify-center text-[12px] font-mono font-semibold shrink-0"
            :class="step.done ? 'bg-positive text-bg' : 'bg-ink text-bg'"
            aria-hidden="true"
          >
            <svg v-if="step.done" viewBox="0 0 24 24" class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
            <template v-else>{{ i + 1 }}</template>
          </span>
          <span class="flex-1 text-[14px] font-medium" :class="step.done ? 'text-mute line-through' : ''">{{ step.label }}</span>
          <svg v-if="!step.done" viewBox="0 0 24 24" class="w-4 h-4 text-mute-2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
        </NuxtLink>
      </li>
    </ol>

    <!-- No plan / plan finished -->
    <NuxtLink
      v-else-if="mode === 'none' || mode === 'finished'"
      to="/plan"
      class="mt-4 inline-flex items-center gap-2 rounded-full bg-ink text-bg px-5 py-2.5 text-[14px] font-semibold hover:bg-accent transition focus-coral"
    >
      {{ mode === 'finished' ? 'Plan the next block' : 'Build my plan' }}
      <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
    </NuxtLink>
  </section>
</template>
