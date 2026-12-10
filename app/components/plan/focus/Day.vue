<script setup lang="ts">
/**
 * The top of the Plan page: the focused day (today unless another day is
 * picked in the week ribbon). Left: the sessions. Right: for today, readiness;
 * for a past day, how it went; for a future day, what it costs.
 */
import {
  sessionLogKey,
  type ApiPlanSession,
  type ApiSessionLogEntry,
  type ApiSessionMatch,
} from '~~/shared/schemas/plan'
import type { ExtraWorkout, SessionOutcome } from '~~/server/services/review/types'
import { classifyIntensity, isHighIntensity, sessionLoad } from '~~/shared/planRules'
import { VERDICT, type Verdict } from '~/utils/plan-outcome'
import { RACE_FLAG_ICON, type DayRace } from '~/utils/races'

const props = defineProps<{
  dateIso: string
  sessions: ApiPlanSession[]
  logs: Record<string, ApiSessionLogEntry>
  matches: Record<string, ApiSessionMatch>
  outcomes: Record<number, SessionOutcome>
  verdicts: Record<number, Verdict>
  extras: ExtraWorkout[]
  pushingId: number | null
  /** Races on this day: shown first, so race morning opens on the race. */
  races?: DayRace[]
}>()
const races = computed(() => props.races ?? [])

const emit = defineEmits<{
  'open-log': [session: ApiPlanSession]
  'quick-mark': [session: ApiPlanSession, status: 'completed' | 'skipped']
  'clear-log': [session: ApiPlanSession]
  'open-edit': [session: ApiPlanSession]
  'delete-session': [session: ApiPlanSession]
  'open-add-session': []
  'push-session': [session: ApiPlanSession]
  'accept-match': [session: ApiPlanSession]
  'reject-match': [session: ApiPlanSession]
  'readiness-changed': []
  pair: [session: ApiPlanSession, workoutId: string]
  unpair: [session: ApiPlanSession]
}>()

const today = localTodayIso()
const isToday = computed(() => props.dateIso === today)
const isPast = computed(() => props.dateIso < today)

const training = computed(() => props.sessions.filter((s) => s.type !== 'rest'))
const key = (s: ApiPlanSession) => sessionLogKey(s.sessionKey, s.weekNumber)
const isKey = (s: ApiPlanSession) => props.outcomes[s.id]?.isKey ?? isHighIntensity(s)

const heading = computed(() => {
  const d = new Date(`${props.dateIso}T00:00:00Z`)
  const long = d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' })
  const diff = Math.round((d.getTime() - new Date(`${today}T00:00:00Z`).getTime()) / 86_400_000)
  const rel = diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : diff === -1 ? 'Yesterday' : null
  return { rel, long }
})
const plannedMin = computed(() => training.value.reduce((a, s) => a + (s.durationMin ?? 0), 0))

/* past day: what happened */
const dayDone = computed(() => {
  let planned = 0
  let actual = 0
  const counts: Partial<Record<Verdict, number>> = {}
  for (const s of training.value) {
    const v = props.verdicts[s.id] ?? 'pending'
    counts[v] = (counts[v] ?? 0) + 1
    planned += s.durationMin ?? 0
    const o = props.outcomes[s.id]
    actual += o?.actualMin ?? props.logs[key(s)]?.actualDurationMin ?? (v === 'hit' || v === 'over' ? (s.durationMin ?? 0) : 0)
  }
  const extra = props.extras.reduce((a, e) => a + e.durationMin, 0)
  return { planned, actual, extra, counts }
})
const dayVerdicts = computed(() =>
  (Object.entries(dayDone.value.counts) as [Verdict, number][]).filter(([v]) => v !== 'pending'),
)

/* future day: what it costs */
const dayCost = computed(() => {
  const load = training.value.reduce((a, s) => a + sessionLoad(s), 0)
  const hard = training.value.filter((s) => classifyIntensity(s) === 'hard').length
  return { load: Math.round(load), hard }
})
</script>

<template>
  <section class="card-raised p-5 md:p-6" aria-labelledby="focus-day-h">
    <div class="grid grid-cols-1 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] gap-6 lg:gap-8">
      <!-- Sessions -->
      <div class="min-w-0">
        <div class="flex items-baseline justify-between gap-3 mb-4">
          <h2 id="focus-day-h" class="flex items-baseline gap-2 min-w-0">
            <span v-if="heading.rel" class="font-display font-extrabold text-[22px] md:text-[26px] leading-none tracking-tight" :class="isToday ? 'text-accent' : ''">{{ heading.rel }}</span>
            <span :class="heading.rel ? 'text-[13px] font-mono text-mute truncate' : 'font-display font-extrabold text-[22px] md:text-[26px] leading-none tracking-tight'">{{ heading.long }}</span>
          </h2>
          <span v-if="training.length > 1" class="text-[11px] font-mono uppercase tracking-mono text-mute-2 tnum shrink-0">{{ fmtMinutes(plannedMin) }}</span>
        </div>

        <div v-if="races.length" class="space-y-2 mb-6">
          <NuxtLink
            v-for="r in races"
            :key="r.id"
            :to="`/races/${r.id}`"
            class="flex items-center gap-4 rounded-card-tight bg-accent text-bg px-4 py-3.5 hover:opacity-95 transition focus-coral"
          >
            <svg viewBox="0 0 24 24" class="w-8 h-8 shrink-0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="RACE_FLAG_ICON" /></svg>
            <span class="min-w-0 flex-1">
              <span class="block text-[11px] font-mono uppercase tracking-mono font-bold opacity-85">
                {{ isToday ? 'Race day' : isPast ? 'Raced' : 'Race' }}<template v-if="r.priority"> · {{ r.priority }} race</template>
              </span>
              <span class="block font-display font-extrabold text-[20px] md:text-[22px] leading-tight tracking-tight truncate">{{ r.name }}</span>
              <span class="block text-[12.5px] opacity-85 truncate">{{ r.distanceLabel }}<template v-if="r.location"> · {{ r.location }}</template></span>
            </span>
            <span class="text-[11px] font-mono uppercase tracking-mono opacity-80 shrink-0 hidden sm:inline">Race page ›</span>
          </NuxtLink>
        </div>

        <div v-if="training.length" class="space-y-6">
          <PlanFocusSession
            v-for="s in training"
            :key="s.id"
            :session="s"
            :log="logs[key(s)] ?? null"
            :match="matches[key(s)] ?? null"
            :outcome="outcomes[s.id] ?? null"
            :verdict="verdicts[s.id] ?? 'pending'"
            :is-key="isKey(s)"
            :upcoming="!isPast"
            :pushing="pushingId === s.id"
            :day-extras="extras"
            @quick-mark="(st) => emit('quick-mark', s, st)"
            @clear-log="emit('clear-log', s)"
            @open-log="emit('open-log', s)"
            @open-edit="emit('open-edit', s)"
            @accept-match="emit('accept-match', s)"
            @reject-match="emit('reject-match', s)"
            @push="emit('push-session', s)"
            @delete="emit('delete-session', s)"
            @pair="(id) => emit('pair', s, id)"
            @unpair="emit('unpair', s)"
          />
        </div>
        <div v-else-if="!races.length" class="py-2">
          <p class="font-display font-bold text-[18px] leading-tight">Rest day</p>
          <p class="text-[13px] text-mute mt-1">Nothing planned. Recovery is part of the plan.</p>
        </div>

        <div v-if="extras.length" class="mt-5 pt-4 border-t border-line">
          <h3 class="text-[11px] font-mono uppercase tracking-mono text-mute mb-2">Also trained</h3>
          <ul class="space-y-1">
            <li v-for="e in extras" :key="e.workoutId" class="flex items-center justify-between gap-3 text-[12.5px]">
              <NuxtLink :to="`/activities/${e.workoutId}`" class="flex items-center gap-2 min-w-0 hover:text-accent transition">
                <span class="w-1.5 h-1.5 rounded-full shrink-0" :style="{ background: sportColor(e.sport) }" aria-hidden="true" />
                <span class="truncate">{{ e.title }}</span>
              </NuxtLink>
              <span class="font-mono text-mute tnum shrink-0">{{ fmtMinutes(e.durationMin) }}</span>
            </li>
          </ul>
        </div>

        <button
          type="button"
          class="mt-5 text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink transition rounded focus-coral"
          @click="emit('open-add-session')"
        >
          + Add session
        </button>
      </div>

      <!-- Context -->
      <aside class="min-w-0 border-t lg:border-t-0 lg:border-l border-line pt-5 lg:pt-0 lg:pl-8">
        <PlanFocusReadiness v-if="isToday" @changed="emit('readiness-changed')" />

        <div v-else-if="isPast">
          <h3 class="text-[11px] font-mono uppercase tracking-mono text-mute mb-3">How it went</h3>
          <template v-if="training.length">
            <div class="flex items-baseline gap-2">
              <span class="font-display font-extrabold text-[30px] leading-none tnum">{{ fmtMinutes(dayDone.actual) }}</span>
              <span class="text-[12px] font-mono text-mute tnum">of {{ fmtMinutes(dayDone.planned) }} planned</span>
            </div>
            <div class="relative h-2 rounded-full bg-line mt-3 overflow-hidden" aria-hidden="true">
              <div class="absolute inset-y-0 left-0 rounded-full bg-ink-2/70" :style="{ width: `${Math.min(100, (dayDone.actual / Math.max(1, dayDone.planned)) * 100)}%` }" />
            </div>
            <ul class="mt-4 space-y-1.5">
              <li v-for="[v, n] in dayVerdicts" :key="v" class="flex items-center gap-2 text-[12.5px]">
                <span class="w-2 h-2 rounded-sm" :style="{ background: VERDICT[v].color }" aria-hidden="true" />
                <span class="text-ink-2">{{ n }} {{ VERDICT[v].label.toLowerCase() }}</span>
              </li>
            </ul>
          </template>
          <p v-if="dayDone.extra" class="text-[12px] font-mono text-mute mt-3">+{{ fmtMinutes(dayDone.extra) }} unplanned</p>
          <p v-if="!training.length && !dayDone.extra" class="text-[12.5px] text-mute">A rest day.</p>
        </div>

        <div v-else>
          <h3 class="text-[11px] font-mono uppercase tracking-mono text-mute mb-3">What it costs</h3>
          <dl v-if="training.length" class="grid grid-cols-3 lg:grid-cols-1 gap-3">
            <div>
              <dt class="text-[12px] text-mute">Time</dt>
              <dd class="font-display font-bold text-[18px] leading-tight tnum">{{ fmtMinutes(plannedMin) }}</dd>
            </div>
            <div>
              <dt class="text-[12px] text-mute">Est. load</dt>
              <dd class="font-display font-bold text-[18px] leading-tight tnum">{{ dayCost.load }}</dd>
            </div>
            <div>
              <dt class="text-[12px] text-mute">Hard sessions</dt>
              <dd class="font-display font-bold text-[18px] leading-tight tnum">{{ dayCost.hard }}</dd>
            </div>
          </dl>
          <p v-else class="text-[12.5px] text-mute">Nothing planned.</p>
        </div>
      </aside>
    </div>
  </section>
</template>
