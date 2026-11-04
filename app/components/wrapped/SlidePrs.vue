<script setup lang="ts">
import { sportColor } from '~/utils/sport'
import { SPORT_NAME, fmtDay, type SlideCtx } from './format'

const props = defineProps<{ ctx: SlideCtx }>()
const d = computed(() => props.ctx.data)
const rows = computed(() => d.value.prs!.slice(0, 6))
const sportOf = (s: string) => (s === 'volume' ? 'other' : s)
const nameOf = (s: string) => (s === 'volume' ? 'Volume' : SPORT_NAME[s as keyof typeof SPORT_NAME])
</script>

<template>
  <WrappedFrame tone="paper" tint="bike" label="Personal records" :year="d.year" :seed="17" :cx="860" :cy="1560">
    <h2 class="font-display font-extrabold text-[168px] leading-[0.86] tracking-[-0.04em] wr-in" style="--i: 1">New<br /><span class="text-accent">bests.</span></h2>
    <ol class="mt-[64px] divide-y-[3px] divide-ink/15 border-y-[3px] border-ink">
      <li v-for="(p, i) in rows" :key="p.id" class="grid grid-cols-[auto_1fr_auto] items-center gap-x-[28px] py-[30px] wr-in" :style="{ '--i': 2 + i }">
        <span class="w-[22px] h-[22px] rounded-full" :style="{ background: sportColor(sportOf(p.sport)) }" :title="nameOf(p.sport)" />
        <span>
          <span class="block font-display font-bold text-[52px] leading-none">{{ p.label }}</span>
          <span class="block font-mono text-[24px] uppercase tracking-[0.16em] text-mute mt-[10px]">{{ nameOf(p.sport) }} · {{ fmtDay(p.date) }}</span>
        </span>
        <span class="font-display font-extrabold text-[84px] leading-none tracking-[-0.02em] tnum">{{ p.valueText }}</span>
      </li>
    </ol>
  </WrappedFrame>
</template>
