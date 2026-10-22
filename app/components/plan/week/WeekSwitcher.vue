<script setup lang="ts">
import type { ApiPlanWeek } from '~~/shared/schemas/plan'
import { PHASE_LABELS } from '~~/shared/schemas/plan'

const props = defineProps<{
  weeks: ApiPlanWeek[]
  selectedWeekNumber: number
  currentWeekNumber: number
  /** Plan is over: no week is "now" and there is nothing to jump back to. */
  finished?: boolean
}>()
const emit = defineEmits<{
  select: [weekNumber: number]
}>()

const selectedWeek = computed(() =>
  props.weeks.find((w) => w.weekNumber === props.selectedWeekNumber) ?? null,
)
const idx = computed(() =>
  props.weeks.findIndex((w) => w.weekNumber === props.selectedWeekNumber),
)
const canPrev = computed(() => idx.value > 0)
const canNext = computed(() => idx.value >= 0 && idx.value < props.weeks.length - 1)

function goPrev() {
  if (!canPrev.value) return
  emit('select', props.weeks[idx.value - 1]!.weekNumber)
}
function goNext() {
  if (!canNext.value) return
  emit('select', props.weeks[idx.value + 1]!.weekNumber)
}
function goToday() {
  emit('select', props.currentWeekNumber)
}
function formatRange(weekStartIso: string) {
  const start = new Date(`${weekStartIso}T00:00:00Z`)
  const end = new Date(start)
  end.setUTCDate(end.getUTCDate() + 6)
  const fmt = (d: Date) =>
    d.toLocaleDateString('en-US', { day: '2-digit', month: 'short' })
  return `${fmt(start)} → ${fmt(end)}`
}

const open = ref(false)
function toggle() {
  open.value = !open.value
}
function pick(weekNumber: number) {
  emit('select', weekNumber)
  open.value = false
}

const isCurrent = computed(() => !props.finished && props.selectedWeekNumber === props.currentWeekNumber)
</script>

<template>
  <div class="bg-card border border-line rounded-card-tight p-3 flex items-center gap-2 relative">
    <button
      type="button"
      class="w-10 h-10 rounded-full border border-line bg-bg text-mute hover:text-ink hover:border-ink transition flex items-center justify-center disabled:opacity-30 disabled:hover:text-mute disabled:hover:border-line"
      :disabled="!canPrev"
      aria-label="Previous week"
      @click="goPrev"
    >
      <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
        <path d="m15 18-6-6 6-6" />
      </svg>
    </button>

    <button
      type="button"
      class="flex-1 min-w-0 px-3 py-1.5 text-left rounded-card-tight hover:bg-bg transition"
      @click="toggle"
    >
      <div class="flex items-center gap-2 mb-0.5">
        <span class="font-display font-extrabold text-[20px] leading-none">
          Week {{ selectedWeek?.weekNumber ?? '—' }}
        </span>
        <span
          v-if="selectedWeek"
          class="text-[11px] font-mono uppercase tracking-mono px-2 py-0.5 rounded-full bg-line text-ink-2"
        >
          {{ PHASE_LABELS[selectedWeek.phase] }}
        </span>
        <span
          v-if="isCurrent"
          class="text-[11px] font-mono uppercase tracking-mono px-2 py-0.5 rounded-full bg-accent text-bg"
        >
          Now
        </span>
      </div>
      <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2">
        {{ selectedWeek ? formatRange(selectedWeek.weekStartDate) : '' }}
      </div>
    </button>

    <button
      v-if="!isCurrent && !finished"
      type="button"
      class="px-3 py-1.5 rounded-card-tight border border-line text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink hover:border-ink transition"
      @click="goToday"
    >
      Today
    </button>

    <button
      type="button"
      class="w-10 h-10 rounded-full border border-line bg-bg text-mute hover:text-ink hover:border-ink transition flex items-center justify-center disabled:opacity-30 disabled:hover:text-mute disabled:hover:border-line"
      :disabled="!canNext"
      aria-label="Next week"
      @click="goNext"
    >
      <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
        <path d="m9 18 6-6-6-6" />
      </svg>
    </button>

    <!-- Week dropdown -->
    <div
      v-if="open"
      class="absolute left-0 right-0 top-full mt-2 z-20 bg-card border border-line rounded-card-tight shadow-lg max-h-[60vh] overflow-y-auto"
    >
      <ul>
        <li v-for="w in weeks" :key="w.weekNumber">
          <button
            type="button"
            class="w-full text-left px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-bg transition border-l-2"
            :class="w.weekNumber === selectedWeekNumber ? 'border-accent bg-bg' : 'border-transparent'"
            @click="pick(w.weekNumber)"
          >
            <div class="min-w-0">
              <div class="flex items-center gap-2">
                <span class="font-display font-bold text-[14px]">Week {{ w.weekNumber }}</span>
                <span
                  v-if="!finished && w.weekNumber === currentWeekNumber"
                  class="text-[11px] font-mono uppercase tracking-mono px-1.5 rounded-full bg-accent text-bg"
                >
                  Now
                </span>
              </div>
              <div class="text-[11px] text-mute truncate">{{ w.focus ?? '—' }}</div>
            </div>
            <div class="text-right shrink-0">
              <div class="text-[11px] font-mono uppercase tracking-mono text-mute-2">
                {{ PHASE_LABELS[w.phase] }}
              </div>
              <div class="text-[11px] font-mono text-mute">{{ formatRange(w.weekStartDate) }}</div>
            </div>
          </button>
        </li>
      </ul>
    </div>
  </div>
</template>
