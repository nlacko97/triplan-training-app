<script setup lang="ts">
import { sportColor } from '~/utils/sport'
import { SPORT_NAME, SPORT_ORDER, fmtDec, fmtInt, type SlideCtx } from './format'

const props = defineProps<{ ctx: SlideCtx }>()
const d = computed(() => props.ctx.data)
const maskId = `wr-donut-${useId()}`

const rows = computed(() => {
  const by = d.value.totals!.bySport
  const total = Object.values(by).reduce((s, v) => s + (v?.hours ?? 0), 0) || 1
  return SPORT_ORDER.filter((s) => by[s] && by[s]!.hours > 0)
    .map((s) => ({ sport: s, name: SPORT_NAME[s], ...by[s]!, share: by[s]!.hours / total }))
    .sort((a, b) => b.hours - a.hours)
})
const top = computed(() => rows.value[0]!)
const R = 250
const segments = computed(() => {
  let acc = 0
  return rows.value.map((r) => {
    const gap = rows.value.length > 1 ? 0.006 : 0
    const seg = { sport: r.sport, len: Math.max(0, r.share - gap), start: acc }
    acc += r.share
    return seg
  })
})
</script>

<template>
  <WrappedFrame tone="paper" :tint="top.sport === 'other' ? 'accent' : top.sport" label="Where the hours went" :year="d.year" :seed="8" :cx="540" :cy="520">
    <div class="relative mx-auto w-[640px] h-[640px] wr-in" style="--i: 1">
      <svg viewBox="0 0 640 640" class="w-full h-full -rotate-90" role="img" :aria-label="`${top.name} ${Math.round(top.share * 100)}% of your hours`">
        <defs>
          <mask :id="maskId" maskUnits="userSpaceOnUse" x="0" y="0" width="640" height="640">
            <circle cx="320" cy="320" :r="R" fill="none" stroke="white" stroke-width="200" pathLength="1" class="wr-draw" />
          </mask>
        </defs>
        <circle cx="320" cy="320" :r="R" fill="none" stroke="currentColor" stroke-width="130" opacity="0.07" />
        <g :mask="`url(#${maskId})`">
          <circle
            v-for="s in segments"
            :key="s.sport"
            cx="320" cy="320" :r="R" fill="none" stroke-width="130" pathLength="1"
            :stroke="sportColor(s.sport)"
            :stroke-dasharray="`${s.len} ${1 - s.len}`"
            :stroke-dashoffset="-s.start"
          />
        </g>
      </svg>
      <div class="absolute inset-0 flex flex-col items-center justify-center text-center">
        <p class="font-display font-extrabold text-[170px] leading-none tracking-[-0.03em]"><WrappedCount :value="Math.round(top.share * 100)" /><span class="text-[70px] text-mute">%</span></p>
        <p class="font-mono text-[28px] uppercase tracking-[0.2em] text-mute mt-[8px]">{{ top.name }}</p>
      </div>
    </div>
    <ul class="mt-[72px] space-y-[26px]">
      <li v-for="(r, i) in rows" :key="r.sport" class="wr-in grid grid-cols-[28px_1fr_auto] items-center gap-x-[26px]" :style="{ '--i': 3 + i }">
        <span class="w-[28px] h-[28px] rounded-[9px]" :style="{ background: sportColor(r.sport) }" />
        <span class="font-display font-bold text-[56px] leading-none">{{ r.name }}</span>
        <span class="text-right">
          <span class="font-display font-extrabold text-[56px] leading-none tnum">{{ fmtDec(r.hours, r.hours < 100 ? 1 : 0) }}<span class="text-[30px] text-mute font-bold"> h</span></span>
          <span class="block font-mono text-[24px] text-mute mt-[6px] tnum">{{ r.km >= 1 ? fmtInt(r.km) + ' km · ' : '' }}{{ r.sessions }} sessions</span>
        </span>
      </li>
    </ul>
  </WrappedFrame>
</template>
