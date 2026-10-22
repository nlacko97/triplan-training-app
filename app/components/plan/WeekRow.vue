<script setup lang="ts">
import {
  PHASE_LABELS,
  sessionLogKey,
  type ApiPlanSession,
  type ApiPlanWeek,
  type ApiSessionLogEntry,
  type ApiWeeklyCheckinEntry,
  type PlanPhase,
} from '~~/shared/schemas/plan'

const props = defineProps<{
  week: ApiPlanWeek
  sessions: ApiPlanSession[]
  logs: Record<string, ApiSessionLogEntry>
  checkin: ApiWeeklyCheckinEntry | null
  expanded: boolean
}>()
const emit = defineEmits<{
  toggle: []
  'open-log': [session: ApiPlanSession]
  'quick-mark': [session: ApiPlanSession, status: 'completed' | 'skipped']
  'clear-log': [session: ApiPlanSession]
  'open-edit': [session: ApiPlanSession]
  'delete-session': [session: ApiPlanSession]
  'open-checkin': []
  'open-add-session': [dayOfWeek: number]
}>()

const PHASE_TONE: Record<PlanPhase, string> = {
  base: 'bg-line text-ink-2',
  build: 'bg-accent-soft text-accent',
  peak: 'bg-ink text-bg',
  taper: 'bg-bg text-ink border border-line',
  race: 'bg-accent text-bg',
  recovery: 'bg-positive-soft text-positive',
}

const dayLabels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

const trainingSessions = computed(() =>
  props.sessions.filter((s) => s.type !== 'rest'),
)
const totalMinutes = computed(() =>
  trainingSessions.value.reduce((sum, s) => sum + (s.durationMin ?? 0), 0),
)
const hours = computed(() => (totalMinutes.value / 60).toFixed(1))

const completedCount = computed(
  () => trainingSessions.value.filter((s) => props.logs[sessionLogKey(s.sessionKey, s.weekNumber)]?.status === 'completed').length,
)
const skippedCount = computed(
  () => trainingSessions.value.filter((s) => props.logs[sessionLogKey(s.sessionKey, s.weekNumber)]?.status === 'skipped').length,
)
const totalCount = computed(() => trainingSessions.value.length)
const progressPct = computed(() =>
  totalCount.value === 0 ? 0 : completedCount.value / totalCount.value,
)

const sessionsByDay = computed(() => {
  const map = new Map<number, ApiPlanSession[]>()
  for (const s of props.sessions) {
    const list = map.get(s.dayOfWeek) ?? []
    list.push(s)
    map.set(s.dayOfWeek, list)
  }
  return map
})

const weekStartLabel = computed(() => {
  const d = new Date(`${props.week.weekStartDate}T00:00:00Z`)
  return d.toLocaleDateString('en-US', { day: '2-digit', month: 'short' })
})

function logFor(session: ApiPlanSession): ApiSessionLogEntry | null {
  return props.logs[sessionLogKey(session.sessionKey, session.weekNumber)] ?? null
}
</script>

<template>
  <div class="bg-card border border-line rounded-card-tight">
    <button
      type="button"
      class="w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-bg transition"
      @click="emit('toggle')"
    >
      <div class="w-10 shrink-0">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2">Wk</div>
        <div class="font-display font-extrabold text-[20px] leading-none">{{ week.weekNumber }}</div>
      </div>
      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-2 mb-1 flex-wrap">
          <span
            class="text-[11px] font-mono uppercase tracking-mono px-2 py-0.5 rounded-full"
            :class="PHASE_TONE[week.phase]"
          >
            {{ PHASE_LABELS[week.phase] }}
          </span>
          <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">
            {{ weekStartLabel }}
          </span>
          <span
            v-if="checkin"
            class="text-[11px] font-mono uppercase tracking-mono px-2 py-0.5 rounded-full bg-bg border border-line text-mute"
          >
            ✓ Check-in
          </span>
        </div>
        <div class="text-[13px] truncate">{{ week.focus ?? '—' }}</div>
      </div>

      <!-- Progress -->
      <div v-if="totalCount > 0" class="text-right shrink-0 hidden sm:block w-16">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2">Done</div>
        <div class="font-mono font-semibold text-[13px]">{{ completedCount }}/{{ totalCount }}</div>
      </div>

      <div class="text-right shrink-0">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2">Hours</div>
        <div class="font-mono font-semibold text-[14px]">{{ hours }}</div>
      </div>
      <svg
        viewBox="0 0 24 24"
        class="w-4 h-4 text-mute shrink-0 transition-transform"
        :class="expanded ? 'rotate-90' : ''"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
      >
        <path d="m9 18 6-6-6-6" />
      </svg>
    </button>

    <!-- Progress bar -->
    <div v-if="totalCount > 0" class="px-4 pb-1">
      <div class="h-1 rounded-full bg-bg overflow-hidden flex">
        <div
          class="h-full bg-positive transition-all duration-500"
          :style="{ width: `${progressPct * 100}%` }"
        />
        <div
          v-if="skippedCount"
          class="h-full bg-warn/60"
          :style="{ width: `${(skippedCount / totalCount) * 100}%` }"
        />
      </div>
    </div>

    <div v-if="expanded" class="border-t border-line px-4 py-3 space-y-3">
      <p v-if="week.notes" class="text-[12.5px] text-mute italic leading-relaxed">
        {{ week.notes }}
      </p>

      <!-- Week-level actions -->
      <div class="flex flex-wrap items-center gap-2 -mt-1">
        <button
          type="button"
          class="px-3 py-1.5 rounded-card-tight bg-ink text-bg text-[11px] font-mono uppercase tracking-mono hover:bg-ink-2 transition"
          @click="emit('open-checkin')"
        >
          {{ checkin ? 'Edit check-in' : 'Weekly check-in' }}
        </button>
        <button
          type="button"
          class="px-3 py-1.5 rounded-card-tight border border-line text-[11px] font-mono uppercase tracking-mono text-mute hover:border-ink hover:text-ink transition"
          @click="emit('open-add-session', 1)"
        >
          + Add session
        </button>
      </div>

      <div v-if="sessions.length === 0" class="text-[12.5px] text-mute-2 py-2 text-center">
        No sessions in this week.
      </div>

      <div v-for="(_, dayIdx) in dayLabels" v-else :key="dayIdx" class="grid grid-cols-[40px_1fr] gap-3">
        <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2 pt-2 flex flex-col items-start">
          <span>{{ dayLabels[dayIdx] }}</span>
          <button
            v-if="(sessionsByDay.get(dayIdx + 1)?.length ?? 0) === 0"
            type="button"
            class="mt-1 text-[14px] leading-none text-mute-2 hover:text-ink transition"
            title="Add session"
            @click="emit('open-add-session', dayIdx + 1)"
          >
            +
          </button>
        </div>
        <div class="space-y-2">
          <PlanSessionCard
            v-for="session in sessionsByDay.get(dayIdx + 1) ?? []"
            :key="session.id"
            :session="session"
            :log="logFor(session)"
            @quick-mark="(status) => emit('quick-mark', session, status)"
            @clear-log="emit('clear-log', session)"
            @open-log="emit('open-log', session)"
            @open-edit="emit('open-edit', session)"
            @delete="emit('delete-session', session)"
          />
          <div
            v-if="!sessionsByDay.get(dayIdx + 1)?.length"
            class="text-[11.5px] text-mute-2 font-mono italic pt-2"
          >
            rest
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
