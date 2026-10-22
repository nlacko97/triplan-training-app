<script setup lang="ts">
/**
 * Easy / moderate / hard split as a single stacked strip. Tokens only.
 */
import type { ZoneShare } from '~~/server/services/review/types'

defineProps<{
  label: string
  share: ZoneShare | null
  model?: string
}>()
</script>

<template>
  <div>
    <div class="flex items-baseline justify-between mb-1">
      <span class="text-[11px] font-mono uppercase tracking-mono text-mute-2">{{ label }}</span>
      <span v-if="share && model && model !== 'unknown'" class="text-[11px] font-mono text-mute capitalize">{{ model }}</span>
    </div>
    <div
      v-if="share"
      class="flex h-2 rounded-full overflow-hidden bg-line"
      role="img"
      :aria-label="`${share.lowPct}% easy, ${share.midPct}% moderate, ${share.highPct}% hard`"
    >
      <div class="bg-positive" :style="{ width: `${share.lowPct}%` }" />
      <div class="bg-warn" :style="{ width: `${share.midPct}%` }" />
      <div class="bg-danger" :style="{ width: `${share.highPct}%` }" />
    </div>
    <div v-else class="h-2 rounded-full bg-line opacity-50" />
    <div v-if="share" class="mt-1 text-[11px] font-mono text-mute tabular-nums">
      {{ share.lowPct }}% easy · {{ share.midPct }}% mod · {{ share.highPct }}% hard
    </div>
    <div v-else class="mt-1 text-[11px] font-mono text-mute-2">No zone data</div>
  </div>
</template>
