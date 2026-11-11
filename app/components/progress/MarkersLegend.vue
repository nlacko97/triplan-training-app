<script setup lang="ts">
/** Key for <TimelineMarkers>: only the kinds present in the window. */
import type { Annotation } from '~~/shared/progress'

const props = defineProps<{ markers: Annotation[]; from: string; to: string; phases?: boolean }>()
const LABEL: Record<Annotation['kind'], string> = {
  race: 'Race',
  test: 'Test',
  threshold: 'Threshold change',
  illness: 'Illness',
  injury: 'Injury',
  travel: 'Travel',
}
const kinds = computed(() => {
  const seen = new Set<Annotation['kind']>()
  for (const m of props.markers) if ((m.end ?? m.date) >= props.from && m.date <= props.to) seen.add(m.kind)
  return (Object.keys(LABEL) as Array<Annotation['kind']>).filter((k) => seen.has(k))
})
</script>

<template>
  <ul v-if="kinds.length || phases" class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] font-mono uppercase tracking-mono text-mute">
    <li v-for="k in kinds" :key="k" class="flex items-center gap-1.5">
      <svg width="12" height="12" viewBox="-6 -6 12 12" aria-hidden="true">
        <path v-if="k === 'race'" d="M-2,4 V-4 l5,2 l-5,2" fill="var(--accent)" stroke="var(--accent)" stroke-linejoin="round" />
        <rect v-else-if="k === 'test'" x="-2.6" y="-2.6" width="5.2" height="5.2" transform="rotate(45)" fill="var(--ink)" />
        <path v-else-if="k === 'threshold'" d="M-3,2 L0,-2.5 L3,2" fill="none" stroke="var(--ink-2)" stroke-width="1.6" stroke-linecap="round" />
        <circle v-else-if="k === 'illness' || k === 'injury'" r="2.8" fill="none" stroke="var(--warn)" stroke-width="1.6" />
        <circle v-else r="2.4" fill="var(--mute)" />
      </svg>
      {{ LABEL[k] }}
    </li>
    <li v-if="phases" class="flex items-center gap-1.5">
      <span class="inline-flex h-1 w-5 overflow-hidden rounded-sm" aria-hidden="true">
        <span class="flex-1" style="background: var(--line)" /><span class="flex-1" style="background: var(--accent-soft)" /><span class="flex-1" style="background: var(--ink)" />
      </span>
      Plan phases
    </li>
  </ul>
</template>
