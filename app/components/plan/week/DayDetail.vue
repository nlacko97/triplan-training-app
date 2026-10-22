<script setup lang="ts">
import {
  sessionLogKey,
  type ApiPlanSession,
  type ApiSessionLogEntry,
  type ApiSessionMatch,
} from '~~/shared/schemas/plan'

const props = defineProps<{
  dayOfWeek: number
  dateIso: string
  sessions: ApiPlanSession[]
  logs: Record<string, ApiSessionLogEntry>
  matches?: Record<string, ApiSessionMatch>
  pushingId?: number | null
}>()

const emit = defineEmits<{
  'open-log': [session: ApiPlanSession]
  'quick-mark': [session: ApiPlanSession, status: 'completed' | 'skipped']
  'clear-log': [session: ApiPlanSession]
  'open-edit': [session: ApiPlanSession]
  'delete-session': [session: ApiPlanSession]
  'open-add-session': [dayOfWeek: number]
  'push-session': [session: ApiPlanSession]
  'accept-match': [session: ApiPlanSession]
  'reject-match': [session: ApiPlanSession]
}>()

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

const todayIso = computed(() => localTodayIso())
const isToday = computed(() => props.dateIso === todayIso.value)
const isPast = computed(() => props.dateIso < todayIso.value)

const trainingSessions = computed(() => props.sessions.filter((s) => s.type !== 'rest'))

function logFor(s: ApiPlanSession): ApiSessionLogEntry | null {
  return props.logs[sessionLogKey(s.sessionKey, s.weekNumber)] ?? null
}

function matchFor(s: ApiPlanSession): ApiSessionMatch | null {
  return props.matches?.[sessionLogKey(s.sessionKey, s.weekNumber)] ?? null
}

const dayLabel = computed(() => DAY_NAMES[props.dayOfWeek - 1] ?? '')
const formattedDate = computed(() =>
  new Date(`${props.dateIso}T00:00:00Z`).toLocaleDateString('en-US', {
    day: 'numeric',
    month: 'long',
  }),
)

const totalMinutes = computed(() =>
  trainingSessions.value.reduce((s, x) => s + (x.durationMin ?? 0), 0),
)
</script>

<template>
  <section class="bg-card border border-line rounded-card-tight p-5">
    <header class="flex items-end justify-between gap-3 mb-4">
      <div class="min-w-0">
        <div class="flex items-center gap-2 mb-1">
          <UiMonoLabel>{{ dayLabel }}</UiMonoLabel>
          <span
            v-if="isToday"
            class="text-[11px] font-mono uppercase tracking-mono px-1.5 py-0.5 rounded-full bg-accent text-bg"
          >
            Today
          </span>
          <span
            v-else-if="isPast"
            class="text-[11px] font-mono uppercase tracking-mono px-1.5 py-0.5 rounded-full bg-line text-mute"
          >
            Past
          </span>
        </div>
        <h2 class="font-display font-extrabold text-[24px] leading-tight tracking-tight">
          {{ formattedDate }}
        </h2>
        <p v-if="totalMinutes > 0" class="text-[12px] font-mono text-mute mt-1">
          {{ trainingSessions.length }} session{{ trainingSessions.length === 1 ? '' : 's' }}
          · {{ Math.round((totalMinutes / 60) * 10) / 10 }}h planned
        </p>
      </div>
      <button
        type="button"
        class="px-3 py-2 rounded-card-tight border border-line text-[11px] font-mono uppercase tracking-mono text-mute hover:border-ink hover:text-ink transition shrink-0"
        @click="emit('open-add-session', dayOfWeek)"
      >
        + Add session
      </button>
    </header>

    <div v-if="sessions.length === 0" class="rounded-card-tight border border-dashed border-line p-8 text-center">
      <p class="text-[13px] text-mute">Rest day — recover and stretch.</p>
      <p class="text-[11px] font-mono uppercase tracking-mono text-mute-2 mt-2">
        Use + Add session to plan something extra.
      </p>
    </div>

    <div v-else class="space-y-2.5">
      <PlanSessionCard
        v-for="session in sessions"
        :key="session.id"
        :session="session"
        :log="logFor(session)"
        :match="matchFor(session)"
        :pushing="pushingId === session.id"
        @quick-mark="(status) => emit('quick-mark', session, status)"
        @clear-log="emit('clear-log', session)"
        @open-log="emit('open-log', session)"
        @open-edit="emit('open-edit', session)"
        @push="emit('push-session', session)"
        @delete="emit('delete-session', session)"
        @accept-match="emit('accept-match', session)"
        @reject-match="emit('reject-match', session)"
      />
    </div>
  </section>
</template>
