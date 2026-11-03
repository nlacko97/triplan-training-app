<script setup lang="ts">
import { sportColor, sportTint } from '~/utils/sport'
import { fmtHours, type WeekDay } from './format'

/**
 * This week at a glance: a Mon–Sun strip with one bar per session (solid =
 * done, tinted = still to come, grey = missed or skipped) and hours done vs planned.
 * Without a plan it shows what was trained. Tap → Plan (or Calendar).
 */

const props = defineProps<{
  days: WeekDay[]
  label: string
  to: string
  doneMin: number
  plannedMin: number | null
  sessionsDone: number
  sessionsPlanned: number | null
}>()

const pct = computed(() => {
  if (!props.plannedMin) return null
  return Math.min(100, Math.round((props.doneMin / props.plannedMin) * 100))
})
</script>

<template>
  <NuxtLink :to="to" class="card-tight block p-4 md:p-5 hover:border-ink transition focus-coral" aria-label="This week">
    <div class="flex items-center justify-between gap-3">
      <h2 class="text-[11px] font-mono uppercase tracking-mono text-mute-2">This week</h2>
      <span class="flex items-center gap-1 text-[11px] font-mono uppercase tracking-mono text-mute-2">
        {{ label }}
        <svg viewBox="0 0 24 24" class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
      </span>
    </div>

    <div class="mt-2 flex items-baseline gap-1.5">
      <span class="font-display font-extrabold text-[30px] leading-none tnum">{{ fmtHours(doneMin) }}</span>
      <span class="text-[13px] text-mute">
        <template v-if="plannedMin">of {{ fmtHours(plannedMin) }} h</template>
        <template v-else>h trained</template>
      </span>
      <span v-if="sessionsPlanned" class="ml-auto text-[12px] font-mono text-mute tnum">{{ sessionsDone }}/{{ sessionsPlanned }} sessions</span>
      <span v-else-if="sessionsDone" class="ml-auto text-[12px] font-mono text-mute tnum">{{ sessionsDone }} session{{ sessionsDone === 1 ? '' : 's' }}</span>
    </div>
    <div v-if="pct !== null" class="mt-2.5 h-1.5 rounded-full bg-line overflow-hidden" aria-hidden="true">
      <div class="h-full rounded-full bg-ink transition-all" :style="{ width: `${pct}%` }" />
    </div>

    <ol class="mt-4 grid grid-cols-7 gap-1.5" aria-label="Sessions by day">
      <li v-for="d in days" :key="d.iso" class="flex flex-col items-center gap-1.5 min-w-0">
        <span
          class="text-[11px] font-mono uppercase leading-none"
          :class="d.isToday ? 'text-ink font-bold' : 'text-mute-2'"
        >{{ d.letter }}</span>
        <span
          class="w-7 h-7 rounded-full flex items-center justify-center text-[12px] font-mono tnum leading-none"
          :class="d.isToday ? 'bg-ink text-bg font-bold' : 'text-ink-2'"
        >{{ d.dayNum }}</span>
        <span class="w-full flex flex-col gap-1 min-h-[14px]">
          <span
            v-for="(it, i) in d.items.slice(0, 3)"
            :key="i"
            class="block h-1.5 rounded-full"
            :style="it.state === 'done'
              ? { background: sportColor(it.sport) }
              : it.state === 'planned'
                ? { background: sportTint(it.sport, 0.3) }
                : { background: 'var(--line)' }"
            :title="it.state"
          />
        </span>
      </li>
    </ol>
  </NuxtLink>
</template>
