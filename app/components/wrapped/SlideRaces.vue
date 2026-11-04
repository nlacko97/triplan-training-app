<script setup lang="ts">
import { fmtClock, fmtDay, fmtMonth, raceDistanceLabel, type SlideCtx } from './format'

const props = defineProps<{ ctx: SlideCtx }>()
const d = computed(() => props.ctx.data)
const races = computed(() => d.value.races!.slice(-4))
const extra = computed(() => d.value.races!.length - races.value.length)
</script>

<template>
  <WrappedFrame tone="paper" tint="run" label="Race days" :year="d.year" :seed="23" :cx="180" :cy="360">
    <h2 class="font-display font-extrabold text-[168px] leading-[0.86] tracking-[-0.04em] wr-in" style="--i: 1">
      Race<br /><span class="text-accent">{{ races.length === 1 ? 'day.' : 'days.' }}</span>
    </h2>
    <div class="mt-[60px] space-y-[28px]">
      <article
        v-for="(r, i) in races"
        :key="r.date + r.name"
        class="relative grid grid-cols-[170px_1fr] rounded-[34px] bg-card border-[3px] border-ink overflow-hidden wr-in"
        :style="{ '--i': 2 + i }"
      >
        <div class="bg-ink text-bg flex flex-col items-center justify-center py-[26px]">
          <span class="font-display font-extrabold text-[84px] leading-none tnum">{{ r.date.slice(8, 10).replace(/^0/, '') }}</span>
          <span class="font-mono text-[28px] uppercase tracking-[0.2em] mt-[6px]">{{ fmtMonth(r.date) }}</span>
        </div>
        <div class="px-[34px] py-[26px] min-w-0">
          <div class="flex items-center gap-[16px]">
            <span class="font-mono text-[22px] uppercase tracking-[0.18em] px-[14px] py-[4px] rounded-full bg-accent text-white">{{ raceDistanceLabel(r.distance) }}</span>
            <span v-if="r.location" class="font-mono text-[22px] text-mute truncate">{{ r.location }}</span>
          </div>
          <p class="font-display font-bold text-[46px] leading-[1.02] mt-[12px] truncate">{{ r.name }}</p>
          <p v-if="r.timeSec" class="font-display font-extrabold text-[104px] leading-none tracking-[-0.03em] mt-[8px] tnum">{{ fmtClock(r.timeSec) }}</p>
          <p v-else class="font-mono text-[26px] text-mute mt-[10px]">{{ fmtDay(r.date) }}</p>
        </div>
      </article>
    </div>
    <p v-if="extra > 0" class="mt-[28px] font-mono text-[28px] text-mute wr-in" style="--i: 8">+ {{ extra }} earlier race{{ extra > 1 ? 's' : '' }} this year</p>
  </WrappedFrame>
</template>
