<script setup lang="ts">
/**
 * Ranked, plain-language insights computed server-side
 * (server/services/health/insights.ts). Each card states the numbers and the
 * sample size behind it; strength is shown as a small bar.
 */
import type { Insight } from '~~/shared/health'

const props = defineProps<{ insights: Insight[]; range: string }>()
const emit = defineEmits<{ 'update:range': [value: string] }>()

const RANGES = [
  { v: '90', label: '90d' },
  { v: '180', label: '6m' },
  { v: '365', label: '1y' },
  { v: 'all', label: 'All' },
]
const CAT: Record<Insight['category'], string> = {
  baseline: 'Baseline',
  sleep: 'Sleep',
  load: 'Load → recovery',
  pattern: 'Pattern',
  fitness: 'Fitness',
}
const TONE_VAR = { positive: 'var(--positive)', warn: 'var(--warn)', info: 'var(--mute)' } as const

const expanded = ref(false)
/** Which cards show their statistics ("The numbers", as on /technique). */
const openNumbers = ref<Set<string>>(new Set())
function toggleNumbers(id: string) {
  const next = new Set(openNumbers.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  openNumbers.value = next
}
const visible = computed(() => (expanded.value ? props.insights : props.insights.slice(0, 6)))
</script>

<template>
  <section data-testid="insights">
    <div class="flex items-center justify-between gap-3 mb-3 flex-wrap">
      <UiMonoLabel>Insights · {{ insights.length }} found</UiMonoLabel>
      <div class="inline-flex p-0.5 rounded-card-tight border border-line bg-card" role="tablist" aria-label="Insight sample range">
        <button
          v-for="r in RANGES"
          :key="r.v"
          type="button"
          role="tab"
          :aria-selected="range === r.v"
          class="px-2.5 py-1 rounded-[12px] text-[11px] font-mono uppercase tracking-mono transition"
          :class="range === r.v ? 'bg-ink text-bg' : 'text-mute hover:text-ink'"
          @click="emit('update:range', r.v)"
        >
          {{ r.label }}
        </button>
      </div>
    </div>

    <div v-if="insights.length === 0" class="card-tight px-4 py-6 text-center text-[12px] font-mono uppercase tracking-mono text-mute-2">
      Not enough data in this range for reliable insights
    </div>
    <ul v-else class="grid grid-cols-1 md:grid-cols-2 gap-3">
      <li
        v-for="i in visible"
        :key="i.id"
        class="card-tight p-4 flex gap-3"
        :style="{ borderLeft: `3px solid ${TONE_VAR[i.tone]}` }"
      >
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-2 mb-1.5">
            <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">{{ CAT[i.category] }}</span>
            <span class="text-[11px] font-mono text-mute-2">· {{ i.confidence ? `${i.confidence} · ` : '' }}{{ i.n }} readings</span>
            <span class="ml-auto h-[3px] w-10 rounded-full bg-line overflow-hidden" :title="`Strength ${(i.strength * 100).toFixed(0)}%`">
              <span class="block h-full rounded-full" :style="{ width: `${Math.max(8, i.strength * 100)}%`, background: TONE_VAR[i.tone] }" />
            </span>
          </div>
          <h3 class="font-display font-bold text-[14.5px] leading-snug tracking-tight">{{ i.title }}</h3>
          <p class="text-[12px] text-mute leading-snug mt-1.5">{{ i.detail }}</p>
          <template v-if="i.numbers">
            <button
              type="button"
              class="mt-2 text-[11px] font-mono uppercase tracking-mono text-mute-2 hover:text-ink"
              :aria-expanded="openNumbers.has(i.id)"
              @click="toggleNumbers(i.id)"
            >
              {{ openNumbers.has(i.id) ? 'Hide the numbers' : 'The numbers' }}
            </button>
            <p v-if="openNumbers.has(i.id)" class="mt-1 text-[11px] font-mono text-mute leading-snug tnum">{{ i.numbers }}</p>
          </template>
        </div>
      </li>
    </ul>
    <button
      v-if="insights.length > 6"
      type="button"
      class="mt-3 text-[11px] font-mono uppercase tracking-mono text-mute hover:text-ink underline underline-offset-4"
      @click="expanded = !expanded"
    >
      {{ expanded ? 'Show fewer' : `Show all ${insights.length}` }}
    </button>
  </section>
</template>
