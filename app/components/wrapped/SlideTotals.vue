<script setup lang="ts">
import type { SlideCtx } from './format'

const props = defineProps<{ ctx: SlideCtx }>()
const d = computed(() => props.ctx.data)
const t = computed(() => d.value.totals!)
const cells = computed(() => {
  const out: Array<{ v: number; l: string; unit: string }> = [
    { v: t.value.km, l: 'Distance', unit: 'km' },
    { v: t.value.sessions, l: 'Sessions', unit: '' },
    { v: t.value.activeDays, l: 'Days active', unit: '' },
  ]
  if (t.value.elevationM > 0) out.push({ v: t.value.elevationM, l: 'Climbed', unit: 'm' })
  return out
})
</script>

<template>
  <WrappedFrame tone="paper" tint="accent" :label="d.early ? 'So far' : 'The year in numbers'" :year="d.year" :seed="5" :cx="260" :cy="420">
    <p class="font-mono text-[30px] uppercase tracking-[0.18em] text-mute wr-in" style="--i: 1">You trained for</p>
    <p class="font-display font-extrabold tracking-[-0.04em] leading-[0.82] mt-[10px] wr-in" :class="t.hours >= 1000 ? 'text-[270px]' : 'text-[340px]'" style="--i: 2">
      <WrappedCount :value="t.hours" :decimals="t.hours < 100 ? 1 : 0" />
    </p>
    <p class="font-display font-bold text-[96px] leading-none mt-[10px] text-accent wr-in" style="--i: 3">hours.</p>
    <div class="mt-[72px] grid grid-cols-2 gap-x-[40px] gap-y-[52px] border-t-[3px] border-ink pt-[48px]">
      <div v-for="(c, i) in cells" :key="c.l" class="wr-in" :style="{ '--i': 3 + i }">
        <p class="font-mono text-[26px] uppercase tracking-[0.2em] text-mute">{{ c.l }}<span v-if="c.unit"> · {{ c.unit }}</span></p>
        <p class="font-display font-extrabold text-[104px] leading-[0.95] tracking-[-0.02em] mt-[8px] whitespace-nowrap">
          <WrappedCount :value="c.v" :decimals="c.l === 'Distance' && c.v < 100 ? 1 : 0" />
        </p>
      </div>
    </div>
  </WrappedFrame>
</template>
