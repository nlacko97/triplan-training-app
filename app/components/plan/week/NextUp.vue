<script setup lang="ts">
import { sessionLogKey, type ApiPlanSession, type ApiSessionLogEntry } from '~~/shared/schemas/plan'

/**
 * The "What's next" peek — surfaces the next 3 not-yet-completed sessions
 * across the active plan, so the athlete sees their immediate horizon
 * without scrolling through days. Clicking a row jumps to that session.
 */
const props = defineProps<{
  allSessions: ApiPlanSession[]
  logs: Record<string, ApiSessionLogEntry>
}>()

const emit = defineEmits<{ jump: [weekNumber: number, dayOfWeek: number] }>()

const todayIso = computed(() => localTodayIso())

const upcoming = computed(() => {
  return props.allSessions
    .filter((s) => s.type !== 'rest')
    .filter((s) => s.scheduledDate >= todayIso.value)
    .filter((s) => {
      const log = props.logs[sessionLogKey(s.sessionKey, s.weekNumber)]
      return !log || log.status !== 'completed'
    })
    .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))
    .slice(0, 3)
})

function relDay(iso: string) {
  const d = new Date(`${iso}T00:00:00Z`)
  const today = new Date(`${todayIso.value}T00:00:00Z`)
  const diff = Math.round((d.getTime() - today.getTime()) / 86_400_000)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Tomorrow'
  if (diff < 7)
    return d.toLocaleDateString('en-US', { weekday: 'short' })
  return d.toLocaleDateString('en-US', { day: 'numeric', month: 'short' })
}
</script>

<template>
  <div v-if="upcoming.length > 0" class="bg-card border border-line rounded-card-tight p-5">
    <div class="flex items-center justify-between mb-3">
      <UiMonoLabel>Up next</UiMonoLabel>
      <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">
        {{ upcoming.length }} session{{ upcoming.length === 1 ? '' : 's' }}
      </span>
    </div>
    <ul class="space-y-2">
      <li v-for="(s, idx) in upcoming" :key="s.id">
        <button
          type="button"
          class="w-full text-left flex items-center gap-3 bg-bg hover:bg-line/40 transition rounded-card-tight p-3 border border-transparent hover:border-line"
          @click="emit('jump', s.weekNumber, s.dayOfWeek)"
        >
          <div
            class="w-1 self-stretch rounded-full"
            :style="{ background: sportColor(s.type) }"
          />
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2 mb-0.5">
              <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">
                {{ relDay(s.scheduledDate) }}
              </span>
              <span
class="text-[11px] font-mono uppercase tracking-mono"
                :style="{ color: sportColor(s.type) }">
                · {{ s.type }}
              </span>
            </div>
            <div class="font-display font-bold text-[13px] leading-tight truncate">
              {{ s.title }}
            </div>
          </div>
          <div class="text-right shrink-0">
            <div class="font-mono font-semibold text-[13px]">
              {{ s.durationMin ?? '—' }}<span class="text-[11px] text-mute ml-0.5">min</span>
            </div>
            <div v-if="s.target?.zone" class="text-[11px] font-mono uppercase tracking-mono text-mute mt-0.5">
              {{ s.target.zone }}
            </div>
          </div>
          <span
            v-if="idx === 0"
            class="text-[11px] font-mono uppercase tracking-mono px-1.5 py-0.5 rounded-full bg-accent text-bg shrink-0"
          >
            Next
          </span>
        </button>
      </li>
    </ul>
  </div>
</template>
