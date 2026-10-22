<script setup lang="ts">
/**
 * Compact durability read for one activity (embed on the activity page).
 * Renders nothing for sessions that don't qualify (bike < 90 min, run < 60 min)
 * or while loading / on error — it must never get in the way of the page.
 */
import type { DurabilitySingleResponse } from '../../../server/services/durability/types'

const props = defineProps<{ externalId: string }>()
const api = useApi()
const point = ref<DurabilitySingleResponse['point']>(null)
const loading = ref(true)

async function load() {
  loading.value = true
  try {
    const res = await api<DurabilitySingleResponse>('/api/stats/durability', { query: { externalId: props.externalId } })
    point.value = res.point
  } catch {
    point.value = null
  } finally {
    loading.value = false
  }
}
onMounted(load)
watch(() => props.externalId, load)

const tone = computed(() => {
  const d = point.value?.decouplingPct
  if (d === null || d === undefined) return 'text-mute'
  return d < 5 ? 'text-positive' : d < 10 ? 'text-warn' : 'text-danger'
})
const verdict = computed(() => {
  const d = point.value?.decouplingPct
  if (d === null || d === undefined) return 'No data'
  return d < 5 ? 'Durable' : d < 10 ? 'Some drift' : 'Faded'
})
</script>

<template>
  <div v-if="point" class="card-tight px-4 py-3 flex items-center gap-4 flex-wrap" data-testid="durability-badge">
    <div>
      <div class="text-[11px] font-mono uppercase tracking-mono text-mute">Durability</div>
      <div class="flex items-baseline gap-2">
        <span class="font-display font-bold text-[22px] leading-none tnum" :class="tone">
          {{ point.decouplingPct !== null ? `${point.decouplingPct}%` : '—' }}
        </span>
        <span class="text-[11px] font-mono" :class="tone">{{ verdict }}</span>
      </div>
      <div class="text-[11px] font-mono text-mute-2 mt-0.5">
        {{ point.outputKind === 'power' ? 'Pw:HR' : 'Pa:HR' }} decoupling
        <template v-if="point.source === 'payload'"> · intervals.icu</template>
        <template v-else-if="point.source === 'pending'"> · pending</template>
      </div>
    </div>
    <DurabilitySpark :values="point.efSeries" :width="96" :height="28" />
    <div v-if="point.fadePct !== null || point.hrDriftBpm !== null" class="text-[11px] font-mono text-mute leading-snug">
      <div v-if="point.fadePct !== null">Output at same HR <span class="text-ink tnum">{{ point.fadePct > 0 ? '+' : '' }}{{ point.fadePct }}%</span></div>
      <div v-if="point.hrDriftBpm !== null">HR at same output <span class="text-ink tnum">{{ point.hrDriftBpm > 0 ? '+' : '' }}{{ point.hrDriftBpm }} bpm</span></div>
    </div>
  </div>
</template>
