<script setup lang="ts">
import { fmtInt, type SlideCtx } from './format'

const props = defineProps<{ ctx: SlideCtx }>()
const d = computed(() => props.ctx.data)
const stats = computed(() => {
  const t = d.value.totals
  if (!t || d.value.early) return []
  return [
    { v: fmtInt(t.hours), l: 'hours' },
    { v: fmtInt(t.km), l: 'km' },
    { v: fmtInt(t.sessions), l: 'sessions' },
  ]
})
</script>

<template>
  <WrappedFrame tone="ink" tint="accent" label="Season Wrapped" :year="d.year" :seed="3" :cx="900" :cy="520">
    <p class="font-mono text-[40px] uppercase tracking-[0.18em] text-bg/65 wr-in" style="--i: 1">{{ ctx.firstName }}'s</p>
    <h1
      class="font-display font-extrabold leading-[0.8] tracking-[-0.045em] text-[400px] -ml-[14px] mt-[18px] wr-in"
      style="--i: 2"
      :aria-label="String(d.year)"
    >
      <span class="block">{{ String(d.year).slice(0, 2) }}</span>
      <span class="block text-transparent" style="-webkit-text-stroke: 7px rgb(var(--c-accent))">{{ String(d.year).slice(2) }}</span>
    </h1>
    <p v-if="d.early" class="mt-[64px] font-display font-bold text-[84px] leading-[0.98] tracking-tight wr-in" style="--i: 4">
      Your season<br />is just starting.
    </p>
    <p v-else class="mt-[64px] font-display font-bold text-[96px] leading-[0.95] tracking-tight wr-in" style="--i: 4">
      A year<br />in motion.
    </p>
    <dl v-if="stats.length" class="mt-[80px] grid grid-cols-3 gap-[28px] border-t-[3px] border-bg/25 pt-[36px] wr-in" style="--i: 6">
      <div v-for="s in stats" :key="s.l">
        <dt class="font-mono text-[24px] uppercase tracking-[0.2em] text-bg/60">{{ s.l }}</dt>
        <dd class="font-display font-extrabold text-[84px] leading-none mt-[10px] tnum">{{ s.v }}</dd>
      </div>
    </dl>
    <p class="mt-[56px] font-mono text-[26px] uppercase tracking-[0.2em] text-bg/55 wr-in" style="--i: 7">Tap to begin →</p>
  </WrappedFrame>
</template>
