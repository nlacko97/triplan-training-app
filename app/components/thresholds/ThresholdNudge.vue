<script setup lang="ts">
import { METRIC_LABEL, formatThreshold, type ThresholdSuggestion } from './format'

/**
 * Compact "your thresholds look out of date" nudge. Renders nothing when there
 * are no pending suggestions (or the fetch fails), so it is safe to embed.
 */
const api = useApi()
const suggestions = ref<ThresholdSuggestion[]>([])
try {
  const res = await api<{ suggestions: ThresholdSuggestion[] }>('/api/thresholds')
  suggestions.value = res.suggestions
} catch {
  suggestions.value = []
}
const first = computed(() => suggestions.value[0])
</script>

<template>
  <NuxtLink
    v-if="first"
    to="/settings/metrics"
    class="flex items-center justify-between gap-3 rounded-card-tight border border-line bg-accent-soft px-4 py-3 hover:border-accent transition"
  >
    <div class="min-w-0">
      <UiMonoLabel tone="accent">
        {{ suggestions.length === 1 ? 'Threshold update' : `${suggestions.length} threshold updates` }}
      </UiMonoLabel>
      <div class="text-[13px] mt-0.5 truncate">
        {{ METRIC_LABEL[first.metric] }}:
        <span class="font-mono text-mute">{{ formatThreshold(first.metric, first.currentValue) }}</span>
        →
        <span class="font-mono font-bold">{{ formatThreshold(first.metric, first.proposedValue) }}</span>
      </div>
    </div>
    <span class="text-[11px] font-mono uppercase tracking-mono text-accent shrink-0">Review</span>
  </NuxtLink>
</template>
