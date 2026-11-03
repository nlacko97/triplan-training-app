<script setup lang="ts">
import type { ApiDebrief } from '~~/shared/schemas/debrief'

/** A debrief's content: the deterministic headline lines, then the written summary. */
defineProps<{ debrief: ApiDebrief }>()
</script>

<template>
  <div class="space-y-2 min-w-0">
    <p v-if="debrief.headline?.numbers" class="text-[12px] font-mono tabular-nums text-ink-2 leading-snug">
      {{ debrief.headline.numbers }}
    </p>
    <ul v-if="debrief.headline?.planned || debrief.headline?.vsSimilar" class="space-y-0.5 text-[12px] text-mute leading-snug">
      <li v-if="debrief.headline?.planned"><span class="text-mute-2">Planned:</span> {{ debrief.headline.planned }}</li>
      <li v-if="debrief.headline?.vsSimilar"><span class="text-mute-2">Vs similar:</span> {{ debrief.headline.vsSimilar }}</li>
    </ul>
    <p v-if="debrief.summary" class="text-[13.5px] text-ink-2 leading-relaxed">{{ debrief.summary }}</p>
    <p v-else-if="debrief.status === 'queued'" class="text-[12px] text-mute font-mono">Coach is looking at it…</p>
  </div>
</template>
