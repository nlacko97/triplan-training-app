<script setup lang="ts">
import { sportColor } from '~/utils/sport'
import { SPORT_NAME, SPORT_ORDER, fmtInt, fmtWeekRange, type SlideCtx } from './format'

const props = defineProps<{ ctx: SlideCtx }>()
const d = computed(() => props.ctx.data)
const w = computed(() => d.value.biggestWeek!)
const parts = computed(() => {
  const total = Object.values(w.value.bySport).reduce((s, v) => s + (v ?? 0), 0) || 1
  return SPORT_ORDER.filter((s) => (w.value.bySport[s] ?? 0) > 0).map((s) => ({ sport: s, name: SPORT_NAME[s], hours: w.value.bySport[s]!, pct: ((w.value.bySport[s] ?? 0) / total) * 100 }))
})
const lead = computed(() => [...parts.value].sort((a, b) => b.hours - a.hours)[0]?.sport ?? 'accent')
</script>

<template>
  <WrappedFrame tone="paper" :tint="lead === 'other' ? 'accent' : lead" label="The biggest week" :year="d.year" :seed="11" :cx="780" :cy="1500">
    <p class="font-mono text-[34px] uppercase tracking-[0.16em] text-mute wr-in" style="--i: 1">{{ fmtWeekRange(w.weekStart) }}</p>
    <p class="mt-[12px] leading-none wr-in" style="--i: 2">
      <span class="font-display font-extrabold text-[370px] tracking-[-0.045em] leading-[0.85]"><WrappedCount :value="w.hours" :decimals="1" /></span>
    </p>
    <p class="font-display font-bold text-[84px] -mt-[6px] wr-in" style="--i: 3">hours in <span class="text-accent">one week.</span></p>
    <div class="mt-[88px] wr-in" style="--i: 4">
      <div class="flex h-[64px] rounded-full overflow-hidden gap-[6px]">
        <div v-for="p in parts" :key="p.sport" class="wr-bar h-full first:rounded-l-full last:rounded-r-full" :style="{ width: p.pct + '%', background: sportColor(p.sport) }" />
      </div>
      <ul class="mt-[36px] flex flex-wrap gap-x-[44px] gap-y-[18px]">
        <li v-for="p in parts" :key="p.sport" class="flex items-center gap-[16px] font-mono text-[28px] tnum">
          <span class="w-[24px] h-[24px] rounded-[8px]" :style="{ background: sportColor(p.sport) }" />{{ p.name }} {{ p.hours }} h
        </li>
      </ul>
    </div>
    <dl class="mt-[84px] grid grid-cols-2 gap-[48px] border-t-[3px] border-ink pt-[40px] wr-in" style="--i: 6">
      <div>
        <dt class="font-mono text-[26px] uppercase tracking-[0.2em] text-mute">Sessions</dt>
        <dd class="font-display font-extrabold text-[120px] leading-none mt-[6px] tnum">{{ w.sessions }}</dd>
      </div>
      <div v-if="w.load > 0">
        <dt class="font-mono text-[26px] uppercase tracking-[0.2em] text-mute">Training load</dt>
        <dd class="font-display font-extrabold text-[120px] leading-none mt-[6px] tnum">{{ fmtInt(w.load) }}</dd>
      </div>
    </dl>
  </WrappedFrame>
</template>
